import type { Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { ChatMessageItem } from "@/extensions/message/api/chat";
import { message } from "@/utils/message";

/**
 * 发送域的上行收口（自 useChatSend 抽出）：失败标记与 WS 帧下发。
 *
 * 仅判 socket 存在不够——连接未就绪/重连竞态下 send 可能抛错或报文无声丢失；
 * 断连或异常时把乐观行标记失败并复用断连提示，交给用户手动重发。
 */

type TFunction = ReturnType<typeof useI18n>["t"];

/** 上行通道最小面：真实 WS 与测试替身同构（不依赖连接细节） */
export interface ChatSendSocket {
  send: (data: string) => void;
}

/** 按 client_msg_id 把乐观行标记失败（未命中则静默），可选给出警告提示 */
export function createMarkFailed(messages: Ref<ChatMessageItem[]>) {
  return function markFailed(clientMsgId: string, detail?: string) {
    const target = messages.value.find(
      item => item.client_msg_id === clientMsgId
    );
    if (target) {
      target.sending = false;
      target.failed = true;
    }
    if (detail) message(detail, { type: "warning" });
  };
}

export function createChatFrameSender({
  getSocket,
  isConnected,
  t,
  markFailed
}: {
  getSocket: () => ChatSendSocket | undefined;
  isConnected: () => boolean;
  t: TFunction;
  markFailed: (clientMsgId: string, detail?: string) => void;
}) {
  return function sendChatFrame(
    payload: Record<string, unknown>,
    clientMsgId?: string
  ): boolean {
    const socket = getSocket();
    if (!socket || !isConnected()) {
      if (clientMsgId) markFailed(clientMsgId);
      message(t("chat.disconnected"), { type: "warning" });
      return false;
    }
    try {
      socket.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      if (clientMsgId) markFailed(clientMsgId);
      message(t("chat.disconnected"), { type: "warning" });
      console.warn("[chat] ws send failed:", error);
      return false;
    }
  };
}
