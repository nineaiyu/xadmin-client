import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type { ChatMessageItem } from "@/extensions/message/api/chat";
import { MessageAction } from "@/utils/websocket/protocol";

/**
 * 发送域特征测试：WS 上行收口（断连 / 重连竞态 / send 抛错）、文本乐观上屏
 * 与重发分流（文本 / AI 流式 / 附件引用）。只经 hook 返回面断言可观察行为。
 */

const mocks = vi.hoisted(() => ({ message: vi.fn() }));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));

import { useChatSend } from "./useChatSend";

const item = (overrides: Partial<ChatMessageItem> = {}): ChatMessageItem => ({
  id: 7,
  room_id: 5,
  room_type: "public",
  sender_pk: 1,
  sender_name: "bob",
  sender_avatar: "",
  message_type: "text",
  content: "hello",
  created_time: "2026-10-02T00:00:00Z",
  client_msg_id: "c-1",
  extra: {},
  ...overrides
});

const attachment = (kind: "image" | "video" | "audio" | "file") => ({
  pk: "9",
  filename: "pic.png",
  filesize: 1,
  mime_type: "image/png",
  category: kind,
  kind,
  url: "/api/chat/message/7/file",
  missing: false
});

function buildDeps({
  socketSend = vi.fn(),
  disconnect = false,
  connected = true,
  activeRoomId = 5,
  pushText
}: {
  socketSend?: ReturnType<typeof vi.fn>;
  /** true 模拟未建立连接（socket 为空） */
  disconnect?: boolean;
  connected?: boolean;
  activeRoomId?: number;
  pushText?: ReturnType<typeof vi.fn>;
} = {}) {
  const socketValue = disconnect
    ? undefined
    : { send: socketSend as (frame: string) => void };
  const messages = ref<ChatMessageItem[]>([]);
  const scrollToBottom = vi.fn();
  const sendAi = vi.fn();
  const getSendAi = vi.fn(() => sendAi);
  const pushTextMock =
    pushText ??
    vi.fn((content: string, clientMsgId: string) => {
      messages.value.push(item({ content, client_msg_id: clientMsgId }));
    });
  const api = useChatSend({
    activeRoomId: ref(activeRoomId),
    // 测试替身只实现 send 最小面（生产类型是 WS）
    socket: ref(socketValue) as never,
    connected: ref(connected),
    messages,
    pushText: pushTextMock as (content: string, clientMsgId: string) => void,
    scrollToBottom,
    genClientMsgId: () => "c-new",
    getSendAi
  });
  return {
    api,
    messages,
    socketSend,
    scrollToBottom,
    sendAi,
    getSendAi,
    pushText: pushTextMock
  };
}

const lastFrame = (socketSend: ReturnType<typeof vi.fn>) =>
  JSON.parse(socketSend.mock.calls.at(-1)![0] as string) as {
    action: string;
    data: Record<string, unknown>;
  };

describe("useChatSend 返回面与上行收口", () => {
  it("返回面键集与顺序稳定", () => {
    const { api } = buildDeps();
    expect(Object.keys(api)).toEqual([
      "markFailed",
      "sendChatFrame",
      "send",
      "resend"
    ]);
  });

  it("markFailed：按 client_msg_id 命中置失败态；带 detail 时给出警告提示", () => {
    const { api, messages } = buildDeps();
    messages.value.push(
      item({ client_msg_id: "c-1", sending: true, failed: false })
    );

    api.markFailed("c-1");
    expect(messages.value[0]).toMatchObject({ sending: false, failed: true });
    expect(mocks.message).not.toHaveBeenCalled();

    api.markFailed("c-1", "发送失败");
    expect(mocks.message).toHaveBeenCalledWith("发送失败", { type: "warning" });
  });

  it("markFailed：未命中消息不抛错，但仍提示 detail", () => {
    const { api } = buildDeps();
    expect(() => api.markFailed("missing", "发送失败")).not.toThrow();
    expect(mocks.message).toHaveBeenCalledWith("发送失败", { type: "warning" });
  });

  it("sendChatFrame：无 socket 时标记失败并提示，返回 false", () => {
    const { api, messages } = buildDeps({ disconnect: true });
    messages.value.push(item({ client_msg_id: "c-1", sending: true }));

    expect(api.sendChatFrame({ action: "x" }, "c-1")).toBe(false);
    expect(messages.value[0]).toMatchObject({ sending: false, failed: true });
    expect(mocks.message).toHaveBeenCalledWith("chat.disconnected", {
      type: "warning"
    });
  });

  it("sendChatFrame：连接未就绪（connected=false）同样收口，不交给底层延发", () => {
    const { api, socketSend } = buildDeps({ connected: false });

    expect(api.sendChatFrame({ action: "x" })).toBe(false);
    expect(socketSend).not.toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith("chat.disconnected", {
      type: "warning"
    });
  });

  it("sendChatFrame：send 抛错被捕获（不产生 uncaught），标记失败并 console.warn", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const socketSend = vi.fn(() => {
      throw new Error("InvalidStateError");
    });
    const { api, messages } = buildDeps({ socketSend });
    messages.value.push(item({ client_msg_id: "c-1", sending: true }));

    expect(() => api.sendChatFrame({ action: "x" }, "c-1")).not.toThrow();
    expect(messages.value[0]).toMatchObject({ sending: false, failed: true });
    expect(mocks.message).toHaveBeenCalledWith("chat.disconnected", {
      type: "warning"
    });
    expect(warn).toHaveBeenCalledWith(
      "[chat] ws send failed:",
      expect.any(Error)
    );
  });

  it("sendChatFrame：成功时返回 true 并原样 JSON 下发载荷", () => {
    const { api, socketSend } = buildDeps();

    expect(api.sendChatFrame({ action: "x", data: { a: 1 } }, "c-1")).toBe(
      true
    );
    expect(JSON.parse(socketSend.mock.calls[0][0] as string)).toEqual({
      action: "x",
      data: { a: 1 }
    });
    expect(mocks.message).not.toHaveBeenCalled();
  });
});

describe("useChatSend.send 文本乐观上屏", () => {
  it("无会话 / 空白内容直接跳过（不上屏、不发帧）", () => {
    const noRoom = buildDeps({ activeRoomId: 0 });
    noRoom.api.send("hello");
    expect(noRoom.pushText).not.toHaveBeenCalled();

    const blank = buildDeps();
    blank.api.send("   ");
    expect(blank.pushText).not.toHaveBeenCalled();
    expect(blank.socketSend).not.toHaveBeenCalled();
  });

  it("正常发送：先乐观上屏，再滚动，最后 WS 上行（内容去首尾空白）", () => {
    const { api, pushText, scrollToBottom, socketSend } = buildDeps();

    api.send("  hello  ");

    const first = pushText.mock.calls[0];
    expect(first[0]).toBe("hello");
    expect(first[1]).toBe("c-new");
    expect(pushText.mock.invocationCallOrder[0]).toBeLessThan(
      scrollToBottom.mock.invocationCallOrder[0]
    );
    expect(scrollToBottom.mock.invocationCallOrder[0]).toBeLessThan(
      socketSend.mock.invocationCallOrder[0]
    );
    expect(lastFrame(socketSend)).toEqual({
      action: MessageAction.CHAT_MESSAGE,
      data: { room_id: 5, content: "hello", client_msg_id: "c-new" }
    });
  });

  it("断连发送：乐观气泡被标记失败并提示", () => {
    const { api, messages, socketSend } = buildDeps({ disconnect: true });

    api.send("hello");

    expect(messages.value[0]).toMatchObject({
      content: "hello",
      sending: false,
      failed: true
    });
    expect(socketSend).not.toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith("chat.disconnected", {
      type: "warning"
    });
  });
});

describe("useChatSend.resend 重发分流", () => {
  it("无 client_msg_id：直接跳过，保持原失败态", () => {
    const { api, messages, socketSend, sendAi } = buildDeps();
    const row = item({ client_msg_id: "", failed: true, sending: false });
    messages.value.push(row);

    api.resend(row);

    expect(row).toMatchObject({ failed: true, sending: false });
    expect(socketSend).not.toHaveBeenCalled();
    expect(sendAi).not.toHaveBeenCalled();
  });

  it("文本消息：复位失败标记并沿用原 client_msg_id 重发（不携带 message_type）", () => {
    const { api, socketSend } = buildDeps();
    const row = item({ failed: true, sending: false });

    api.resend(row);

    expect(row).toMatchObject({ failed: false, sending: true });
    expect(lastFrame(socketSend)).toEqual({
      action: MessageAction.CHAT_MESSAGE,
      data: { room_id: 5, content: "hello", client_msg_id: "c-1" }
    });
  });

  it("AI 消息按 message_type 或 room_type 走流式重发，不占 WS", () => {
    const { api, socketSend, sendAi, getSendAi } = buildDeps();

    const byType = item({
      message_type: "ai",
      client_msg_id: "c-ai-1",
      failed: true
    });
    api.resend(byType);
    expect(sendAi).toHaveBeenCalledWith("hello");
    expect(byType).toMatchObject({ failed: false, sending: false });

    const byRoom = item({
      room_type: "ai",
      client_msg_id: "c-ai-2",
      failed: true
    });
    api.resend(byRoom);
    expect(getSendAi).toHaveBeenCalledTimes(2);
    expect(sendAi).toHaveBeenCalledTimes(2);
    expect(socketSend).not.toHaveBeenCalled();
  });

  it.each(["image", "file", "video", "audio"] as const)(
    "%s 附件消息：沿用已上传附件引用上行",
    type => {
      const { api, socketSend } = buildDeps();
      const row = item({
        message_type: type,
        failed: true,
        extra: { file: attachment(type) }
      });

      api.resend(row);

      expect(lastFrame(socketSend)).toEqual({
        action: MessageAction.CHAT_MESSAGE,
        data: {
          room_id: 5,
          content: "hello",
          client_msg_id: "c-1",
          message_type: type,
          file_pk: "9"
        }
      });
    }
  );

  it("附件消息缺 file_pk：保持失败态且不下发", () => {
    const { api, messages, socketSend } = buildDeps();
    const row = item({ message_type: "image", failed: true, extra: {} });
    messages.value.push(row);

    api.resend(row);

    expect(row).toMatchObject({ failed: true, sending: false });
    expect(socketSend).not.toHaveBeenCalled();
  });

  it("重发时上行失败：行重新标记失败，保留重发入口", () => {
    const { api, messages, socketSend } = buildDeps({ disconnect: true });
    const row = item({ failed: true, sending: false });
    messages.value.push(row);

    api.resend(row);

    expect(row).toMatchObject({ failed: true, sending: false });
    expect(socketSend).not.toHaveBeenCalled();
    expect(mocks.message).toHaveBeenCalledWith("chat.disconnected", {
      type: "warning"
    });
  });
});
