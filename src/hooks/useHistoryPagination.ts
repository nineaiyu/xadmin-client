import { ref } from "vue";
import { bindMessageWindow } from "@/components/ChatMessageList/messageWindow";
import {
  loadHistoryPage,
  loadPreviousPage,
  type HistoryPaginationOptions,
  type HistoryPaginationState
} from "./historyPagination";

export type { HistoryPage } from "./historyPagination";

/**
 * 消息历史分页共享层（聊天室 / AI 控制台共用）：before_id 游标向上翻页，
 * 保留滚动位置；超长会话在数据层裁剪到最近 N 条，避免消息行无界堆积。
 * 拉取与拼接的实现见 historyPagination.ts，本 hook 只负责加载态与窗口裁剪的接线。
 */
export function useHistoryPagination<T extends { id: number }, Scope = void>(
  options: HistoryPaginationOptions<T, Scope>
) {
  const { messages, scroller, scrollToBottom } = options;
  const hasMore = ref(false);
  const loadingHistory = ref(false);
  const loadingMore = ref(false);
  /** 首屏历史加载失败（业务码失败或网络异常）：空态文案必须与「确实没有消息」区分 */
  const loadFailed = ref(false);

  const state: HistoryPaginationState<T, Scope> = {
    ...options,
    hasMore,
    loadingHistory,
    loadingMore,
    loadFailed,
    historySeq: { value: 0 }
  };
  bindMessageWindow({ messages, scroller, loadingMore, scrollToBottom });

  return {
    hasMore,
    loadingHistory,
    loadingMore,
    loadFailed,
    loadHistory: (scope: Scope) => loadHistoryPage(state, scope),
    loadMore: () => loadPreviousPage(state)
  };
}
