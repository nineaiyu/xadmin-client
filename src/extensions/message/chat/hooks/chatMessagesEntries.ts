import type {
  ChatAttachment,
  ChatMessageItem
} from "@/extensions/message/api/chat";

/**
 * 乐观上屏消息构造（纯函数，自 chatMessages 抽出）：id 取负数避免与服务端主键
 * 碰撞，房间/发送者取调用时刻的实时快照；本身人新消息先按本地窗口给出撤回资格。
 */

/** 乐观上屏所需的房间与发送者快照（取值为调用时刻的实时值） */
export interface OptimisticMessageContext {
  roomId: number;
  roomType: string;
  sender: { pk: number; username: string; avatar: string };
}

/** 乐观气泡的公共字段（不含消息类型与内容） */
export type OptimisticMessageBase = Pick<
  ChatMessageItem,
  | "id"
  | "room_id"
  | "room_type"
  | "sender_pk"
  | "sender_name"
  | "sender_avatar"
  | "created_time"
  | "client_msg_id"
  | "sending"
  | "can_recall"
>;

export function buildOptimisticBase(
  context: OptimisticMessageContext,
  clientMsgId: string
): OptimisticMessageBase {
  return {
    id: -Date.now(),
    room_id: context.roomId,
    room_type: context.roomType,
    sender_pk: context.sender.pk,
    sender_name: context.sender.username,
    sender_avatar: context.sender.avatar,
    created_time: new Date().toISOString(),
    client_msg_id: clientMsgId,
    sending: true,
    // 乐观上屏即本人新消息：先按本地窗口给出撤回资格（历史/广播下发口径除外），
    // 过期由巡检复位
    can_recall: true
  };
}

export function buildTextEntry(
  base: OptimisticMessageBase,
  content: string
): ChatMessageItem {
  return {
    ...base,
    message_type: "text",
    content,
    extra: {}
  };
}

/** 附件消息的乐观上屏：气泡立即显示文件名/进度，服务端广播回来后按 id 对齐覆盖 */
export function buildAttachmentEntry(
  base: OptimisticMessageBase,
  attachment: ChatAttachment
): ChatMessageItem {
  return {
    ...base,
    message_type: attachment.kind,
    content: attachment.filename,
    extra: { file: attachment }
  };
}
