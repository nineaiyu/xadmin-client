import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import type { AiConsoleFeature, AiConsoleMessage } from "@/api/ai/ai";

const mocks = vi.hoisted(() => {
  type Events = Record<string, (data?: unknown) => void>;
  let captured: Events | null = null;
  let finish: (() => void) | null = null;
  return {
    askStream: vi.fn(
      (_text: string, events: Events, _signal?: AbortSignal) =>
        new Promise<void>(resolve => {
          captured = events;
          finish = resolve;
        })
    ),
    reset: () => {
      captured = null;
      finish = null;
    },
    emit: (kind: string, data?: unknown) => captured?.[kind]?.(data),
    settle: () => finish?.()
  };
});

vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: { askStream: mocks.askStream }
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import { useAiConsoleStream } from "./useAiConsoleStream";

function build() {
  mocks.reset();
  const upsertMessage = vi.fn();
  const stream = useAiConsoleStream({
    t: (key: string) => key,
    feature: ref<AiConsoleFeature>("docs"),
    conversationId: ref(""),
    atBottom: ref(true),
    upsertMessage,
    pushOptimistic: vi.fn(),
    removeOptimistic: vi.fn(),
    scrollToBottom: vi.fn()
  });
  return { upsertMessage, ...stream };
}

describe("useAiConsoleStream 手动中断保留已收增量", () => {
  it("中断时把已累计回答固化为带 partial 标记的本地助手消息", async () => {
    const store = build();
    store.send("第一问");
    mocks.emit("onDelta", "已生成的部分");
    await nextTick();

    store.abortStream();

    expect(store.streaming.value).toBeNull();
    const partial = store.upsertMessage.mock.calls.find(
      ([incoming]) => (incoming as AiConsoleMessage).role === "assistant"
    )?.[0] as AiConsoleMessage | undefined;
    expect(partial).toMatchObject({
      role: "assistant",
      content: "已生成的部分",
      extra: { partial: "ai.streamInterrupted" }
    });
    expect(partial!.id).toBeLessThan(0);

    mocks.settle();
    await flushPromises();
  });

  it("仅收到思考增量时同样固化（content 空、reasoning 保留）", async () => {
    const store = build();
    store.send("第二问");
    mocks.emit("onReasoning", "思考片段");

    store.abortStream();

    const partial = store.upsertMessage.mock.calls.find(
      ([incoming]) => (incoming as AiConsoleMessage).role === "assistant"
    )?.[0] as AiConsoleMessage | undefined;
    expect(partial).toMatchObject({
      content: "",
      reasoning: "思考片段",
      extra: { partial: "ai.streamInterrupted" }
    });

    mocks.settle();
    await flushPromises();
  });

  it("未收到任何增量时中断不留局部消息（与服务端「无增量不落库」口径一致）", async () => {
    const store = build();
    store.send("第三问");
    store.abortStream();

    expect(
      store.upsertMessage.mock.calls.filter(
        ([incoming]) => (incoming as AiConsoleMessage).role === "assistant"
      )
    ).toHaveLength(0);

    mocks.settle();
    await flushPromises();
  });

  it("无进行中流时中断是空操作", () => {
    const store = build();
    store.abortStream();
    expect(store.upsertMessage).not.toHaveBeenCalled();
  });

  it("流正常结束但未收到 done/error 时提示失败（服务端异常断流）", async () => {
    vi.mocked(message).mockClear();
    const store = build();
    store.send("断流问题");

    mocks.settle();
    await flushPromises();

    expect(message).toHaveBeenCalledWith("ai.askFailed", { type: "warning" });
    expect(store.streaming.value).toBeNull();
  });

  it("断流前已到达的增量固化为局部消息（不因缺 done 帧丢失已上屏内容）", async () => {
    vi.mocked(message).mockClear();
    const store = build();
    store.send("断流保留问题");
    mocks.emit("onDelta", "断流前的内容");
    await nextTick();

    mocks.settle();
    await flushPromises();

    const partial = store.upsertMessage.mock.calls.find(
      ([incoming]) => (incoming as AiConsoleMessage).role === "assistant"
    )?.[0] as AiConsoleMessage | undefined;
    expect(partial).toMatchObject({
      role: "assistant",
      content: "断流前的内容",
      extra: { partial: "ai.streamInterrupted" }
    });
    expect(message).toHaveBeenCalledWith("ai.askFailed", { type: "warning" });
  });

  it("流内异常（请求 reject）时同样保留已到达增量", async () => {
    vi.mocked(message).mockClear();
    mocks.askStream.mockImplementationOnce(
      (_text: string, events: Record<string, (data?: unknown) => void>) => {
        events.onDelta?.("异常前的增量");
        return Promise.reject(new Error("network down"));
      }
    );
    const store = build();
    store.send("异常问题");
    await flushPromises();

    const partial = store.upsertMessage.mock.calls.find(
      ([incoming]) => (incoming as AiConsoleMessage).role === "assistant"
    )?.[0] as AiConsoleMessage | undefined;
    expect(partial).toMatchObject({ content: "异常前的增量" });
    expect(store.streaming.value).toBeNull();
  });
});
