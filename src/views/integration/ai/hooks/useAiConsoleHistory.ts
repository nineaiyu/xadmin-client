import type { Ref } from "vue";
import { isSuccess } from "@/api/types";
import {
  aiAssistantApi,
  type AiConsoleFeature,
  type AiConsoleMessage
} from "@/api/ai/ai";
import { useHistoryPagination } from "@/hooks/useHistoryPagination";

/**
 * AI 控制台历史分页（before_id 游标向上翻页，保留滚动位置）：分页机制收敛于
 * 共享层 useHistoryPagination（与聊天室同一套守卫与滚动补偿），本文件只注入
 * 按入口 + 会话拉取的端点口径；三入口各自独立的会话消息流，进入/切换入口
 * 或切换会话拉取最近一页。
 */
export function useAiConsoleHistory({
  feature,
  conversationId,
  messages,
  scroller,
  pendingCount,
  scrollToBottom
}: {
  feature: Ref<AiConsoleFeature>;
  /** 当前会话（空串 = 未选会话时按入口全量，兼容存量调用） */
  conversationId: Ref<string>;
  messages: Ref<AiConsoleMessage[]>;
  scroller: Ref<HTMLElement | null>;
  pendingCount: Ref<number>;
  scrollToBottom: () => void;
}) {
  const history = useHistoryPagination<AiConsoleMessage, string>({
    messages,
    scroller,
    pendingCount,
    scrollToBottom,
    // 入口 + 会话共同决定分页作用域（切换任一维度都从最近一页重拉）
    fetchPage: async ({ beforeId, limit, initial }, scope) => {
      const [current, convId] = scope.split("\u0000");
      const res = await aiAssistantApi.history(
        initial
          ? {
              feature: current as AiConsoleFeature,
              conversation_id: convId || undefined,
              limit
            }
          : {
              feature: current as AiConsoleFeature,
              conversation_id: convId || undefined,
              before_id: beforeId,
              limit
            }
      );
      if (!isSuccess(res)) return null;
      return {
        results: ((res.data?.results ?? []) as AiConsoleMessage[]) || [],
        hasMore: Boolean(res.data?.has_more)
      };
    },
    scopeForLoadMore: () => `${feature.value}\u0000${conversationId.value}`
  });

  return {
    ...history,
    loadHistory: () =>
      history.loadHistory(`${feature.value}\u0000${conversationId.value}`)
  };
}
