import type { ChatMessageItem } from "@/extensions/message/api/chat";

/**
 * 消息撤回资格判定（纯函数，自 chatMessages 抽出）：本地窗口与服务端读侧同口径——
 * 仅本人、未撤回、服务端未明确给 false、创建时刻起算在窗口内。
 */

/**
 * 撤回资格窗口（与服务端 message 应用模型层的 RECALL_WINDOW_MINUTES 同长：2 分钟）。
 * 服务端读侧口径：仅本人、未撤回、now - created_time 在窗口内。
 */
export const RECALL_WINDOW_MS = 2 * 60 * 1000;

/** 是否仍在撤回窗口内（按消息创建时刻起算，与服务端读侧判定同口径） */
function withinRecallWindow(createdTime: string, now: number): boolean {
  const created = Date.parse(createdTime);
  return Number.isFinite(created) && now - created <= RECALL_WINDOW_MS;
}

/** 本地撤回资格判定：仅本人、未撤回、服务端未明确给 false、窗口内 */
export function isLocalRecallEligible(
  item: ChatMessageItem,
  senderPk: number,
  now = Date.now()
): boolean {
  return (
    !item.is_recalled &&
    item.can_recall !== false &&
    item.sender_pk != null &&
    item.sender_pk === senderPk &&
    withinRecallWindow(item.created_time, now)
  );
}

/** 广播/回执不带 can_recall：本人窗口内的新消息按本地窗口补位，服务端明确下发的口径不动 */
export function needsLocalRecallFlag(
  incoming: ChatMessageItem,
  candidate: ChatMessageItem,
  senderPk: number
): boolean {
  return (
    incoming.can_recall === undefined &&
    isLocalRecallEligible(candidate, senderPk)
  );
}

/**
 * 窗口过期巡检：把超窗消息的 can_recall 复位。以 created_time 起算与服务端
 * 同窗口，因此历史下发 true 的本人消息过期后同样收口（服务端那一刻也会判 false），
 * 避免点撤回必失败；他人消息与服务端明确 false 的不受影响。
 */
export function sweepExpiredRecall(
  items: ChatMessageItem[],
  senderPk: number,
  now = Date.now()
): void {
  for (const item of items) {
    if (item.can_recall && !isLocalRecallEligible(item, senderPk, now)) {
      item.can_recall = false;
    }
  }
}
