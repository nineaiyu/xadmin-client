import { describe, expect, it, vi } from "vitest";
import { computed, nextTick, ref } from "vue";

import { useChatComposer } from "./useChatComposer";
import { useChatMention } from "./useChatMention";

/** 假输入区：一段包住 textarea 的 DOM（与宿主的 `inputWrap` 形态一致） */
function fakeInput(value = "", start = 0, end = start) {
  const wrap = document.createElement("div");
  const textarea = document.createElement("textarea");
  textarea.value = value;
  wrap.appendChild(textarea);
  textarea.setSelectionRange(start, end);
  return { wrap, textarea };
}

function build(options: { value?: string; start?: number; end?: number } = {}) {
  const draft = ref(options.value ?? "");
  const roomId = ref<number | undefined>(1);
  const isStreaming = ref(false);
  const onSend = vi.fn();
  const input = fakeInput(options.value ?? "", options.start, options.end);
  const inputWrap = ref<HTMLElement | null>(input.wrap);
  // 复用真实联想 hook：本 spec 只验证输入区行为，候选由 ChatWindow.spec 覆盖
  const mention = useChatMention({
    draft,
    room: computed(() => null),
    contacts: computed(() => [])
  });
  const composer = useChatComposer({
    draft,
    inputWrap,
    roomId: () => roomId.value,
    isStreaming,
    mention,
    onSend
  });
  return { draft, roomId, isStreaming, onSend, input, inputWrap, ...composer };
}

describe("useChatComposer 光标处插入", () => {
  it("无选区时插入到光标处，并把光标停在插入内容之后", async () => {
    const { draft, input, insertEmoji } = build({ value: "ab", start: 1 });

    insertEmoji("X");
    await nextTick();

    expect(draft.value).toBe("aXb");
    expect(input.textarea.selectionStart).toBe(2);
    expect(input.textarea.selectionEnd).toBe(2);
  });

  it("有选区时替换选区内容", () => {
    const { draft, insertEmoji } = build({ value: "abcd", start: 1, end: 3 });

    insertEmoji("X");

    expect(draft.value).toBe("aXd");
  });

  it("输入区未就绪时追加到草稿末尾", () => {
    const { draft, inputWrap, insertEmoji } = build({ value: "ab" });

    inputWrap.value = null;
    insertEmoji("X");

    expect(draft.value).toBe("abX");
  });

  it("AI 命令前缀与表情同一插入口径（补一个空格）", () => {
    const { draft, insertAiCommand } = build({ value: "hi", start: 0 });

    insertAiCommand("/kb");

    expect(draft.value).toBe("/kb hi");
  });
});

describe("useChatComposer 发送与草稿", () => {
  it("提交去除首尾空白并清空草稿", () => {
    const { draft, onSend, submit } = build({ value: "  hello " });

    submit();

    expect(onSend).toHaveBeenCalledWith("hello");
    expect(draft.value).toBe("");
  });

  it("空白草稿不发送也不清空", () => {
    const { draft, onSend, submit } = build({ value: "   " });

    submit();

    expect(onSend).not.toHaveBeenCalled();
    expect(draft.value).toBe("   ");
  });

  it("AI 流式回答进行中不发送（草稿保留，避免消息静默丢失）", () => {
    const { draft, isStreaming, onSend, submit } = build({ value: "hello" });

    isStreaming.value = true;
    submit();

    expect(onSend).not.toHaveBeenCalled();
    expect(draft.value).toBe("hello");
  });

  it("输入法组词确认的 Enter 不发送", () => {
    const { draft, onSend, onComposerKeydown } = build({ value: "拼音" });

    onComposerKeydown(
      new KeyboardEvent("keydown", { key: "Enter", isComposing: true })
    );

    expect(onSend).not.toHaveBeenCalled();
    expect(draft.value).toBe("拼音");
  });

  it("切换会话清空草稿；会话短暂为 undefined 不算切换", async () => {
    const { draft, roomId } = build();

    draft.value = "草稿";
    roomId.value = 2;
    await nextTick();
    expect(draft.value).toBe("");

    draft.value = "草稿";
    roomId.value = undefined;
    await nextTick();
    expect(draft.value).toBe("草稿");
  });
});
