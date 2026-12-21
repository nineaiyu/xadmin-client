import type { Ref } from "vue";
import type {
  ChatAttachment,
  ChatMessageItem
} from "@/extensions/message/api/chat";
import type {
  ChatReactionUpdatePayload,
  ChatRecallPayload
} from "@/utils/websocket/protocol";
import { upsertMessageItem } from "@/hooks/useMessageCollection";
import { needsLocalRecallFlag, sweepExpiredRecall } from "./chatMessagesRecall";
import {
  buildAttachmentEntry,
  buildOptimisticBase,
  buildTextEntry
} from "./chatMessagesEntries";

/**
 * 消息集合的写入口径（乐观上屏 / 服务端对齐 / 撤回 / 表情回应 / 本地撤回窗口）——自 useChat 抽出（行数门禁）。
 *
 * 五处口径必须一致，集中在此才能保证「广播回来的正式载荷覆盖乐观气泡」只写一份：
 * - `upsert`：按 id 或 client_msg_id 命中即覆盖（服务端载荷赢），否则追加；
 *   返回是否为新增（决定滚动/未读计数）；
 * - `pushText / pushAttachment`：乐观上屏（id 取负数避免与服务端主键碰撞）；
 * - `applyRecall`：撤回为终态（清空内容与可撤回标记，保留气泡占位）；
 * - `applyReactions`：回应广播携带**全量**回应表，命中即整体替换（幂等，无需自行合并）；
 * - 本地撤回窗口：can_recall 仅 REST 历史下发，广播/回执不带——本人新消息由本地
 *   按与服务端同长的窗口置位，单一低频巡检过期复位（`dispose` 释放定时器）。
 *   窗口判定与气泡构造见 chatMessagesRecall.ts / chatMessagesEntries.ts。
 */

/** 乐观上屏所需的上下文（房间与发送者快照，取值为调用时刻的实时值） */
export type MessageStoreContext = () => {
  roomId: number;
  roomType: string;
  sender: { pk: number; username: string; avatar: string };
};

export { RECALL_WINDOW_MS } from "./chatMessagesRecall";

/**
 * 窗口过期巡检间隔。取舍：不在每条消息上挂到期定时器（消息多时定时器数量随之
 * 增长，且逐个清理易漏），只用一个低频 interval 扫消息数组，过期最迟一个间隔
 * 后隐藏按钮；间隔内的少量超窗残留点击会收到服务端的窗口校验提示，无害。
 */
const RECALL_SWEEP_INTERVAL_MS = 15_000;

export function createMessageStore(
  messages: Ref<ChatMessageItem[]>,
  context: MessageStoreContext
) {
  const senderPk = () => context().sender.pk;

  function upsert(incoming: ChatMessageItem): boolean {
    return upsertMessageItem(messages, incoming, {
      findMatch: (item, incomingItem) =>
        item.id === incomingItem.id ||
        (!!incomingItem.client_msg_id &&
          item.client_msg_id === incomingItem.client_msg_id),
      merge: (existing, incomingItem) => {
        const merged: ChatMessageItem = {
          ...existing,
          ...incomingItem,
          sending: false,
          failed: false
        };
        // undefined 不覆盖旧值：本地置位在乐观气泡对齐正式载荷后继续有效
        if (needsLocalRecallFlag(incomingItem, merged, senderPk())) {
          merged.can_recall = true;
        }
        return merged;
      },
      // 纯新消息（如其他端登录的同账号广播）同样按本地窗口补位
      prepareAppend: incomingItem =>
        needsLocalRecallFlag(incomingItem, incomingItem, senderPk())
          ? { ...incomingItem, can_recall: true }
          : incomingItem
    });
  }

  function applyRecall(payload: ChatRecallPayload) {
    const target = messages.value.find(item => item.id === payload.message_id);
    if (target) {
      target.is_recalled = true;
      target.content = "";
      target.can_recall = false;
    }
  }

  /** 表情回应广播（chat_reaction）：reactions 为全量表，整体替换本地状态 */
  function applyReactions(payload: ChatReactionUpdatePayload) {
    const target = messages.value.find(item => item.id === payload.message);
    if (target) {
      target.extra = { ...target.extra, reactions: payload.reactions };
    }
  }

  function pushText(content: string, clientMsgId: string) {
    messages.value.push(
      buildTextEntry(buildOptimisticBase(context(), clientMsgId), content)
    );
  }

  /** 附件消息的乐观上屏：气泡立即显示文件名/进度，服务端广播回来后按 id 对齐覆盖 */
  function pushAttachment(attachment: ChatAttachment, clientMsgId: string) {
    messages.value.push(
      buildAttachmentEntry(
        buildOptimisticBase(context(), clientMsgId),
        attachment
      )
    );
  }

  const sweepTimer = setInterval(
    () => sweepExpiredRecall(messages.value, senderPk()),
    RECALL_SWEEP_INTERVAL_MS
  );

  /** 释放窗口巡检定时器（hook 卸载时调用，避免常驻 interval） */
  function dispose() {
    clearInterval(sweepTimer);
  }

  return {
    upsert,
    applyRecall,
    applyReactions,
    pushText,
    pushAttachment,
    dispose
  };
}
