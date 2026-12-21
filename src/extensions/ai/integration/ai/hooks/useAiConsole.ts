import { onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { AiConsoleFeature } from "@/api/ai/ai";
import { useAiConsoleScroll } from "./useAiConsoleScroll";
import { useAiConsoleMessages } from "./useAiConsoleMessages";
import { useAiConsoleHistory } from "./useAiConsoleHistory";
import { useAiConsoleStream } from "./useAiConsoleStream";
import { useAiConsoleActions } from "./useAiConsoleActions";
import { useAiConsoleManage } from "./useAiConsoleManage";
import { useAiConsoleResend } from "./useAiConsoleResend";
import { useAiConversations } from "./useAiConversations";

/** AI 助手控制台状态：消息按会话隔离，切换入口/会话重拉历史。 */
export function useAiConsole() {
  const { t } = useI18n();
  const feature = ref<AiConsoleFeature>("docs");
  const { scroller, atBottom, pendingCount, scrollToBottom, onScroll } =
    useAiConsoleScroll();
  const conversations = useAiConversations({ t, feature });

  const {
    messages,
    messageGroups,
    upsertMessage,
    pushOptimistic,
    removeOptimistic
  } = useAiConsoleMessages({ feature, atBottom, pendingCount, scrollToBottom });

  const history = useAiConsoleHistory({
    feature,
    conversationId: conversations.currentId,
    messages,
    scroller,
    pendingCount,
    scrollToBottom
  });

  const stream = useAiConsoleStream({
    t,
    feature,
    conversationId: conversations.currentId,
    onConversation: id => {
      if (id && conversations.currentId.value !== id) {
        conversations.currentId.value = id;
        conversations.loadList();
      }
    },
    atBottom,
    upsertMessage,
    pushOptimistic,
    removeOptimistic,
    scrollToBottom
  });

  const { nlRunning, runNl, executeAction } = useAiConsoleActions({
    t,
    conversationId: conversations.currentId,
    upsertMessage
  });

  const manage = useAiConsoleManage({ t, messages });
  const resend = useAiConsoleResend({
    t,
    conversationId: conversations.currentId,
    messages,
    send: stream.send,
    abortStream: stream.abortStream
  });

  watch(
    feature,
    () => {
      stream.abortStream();
      conversations.loadList();
    },
    { immediate: true }
  );

  watch(conversations.currentId, () => history.loadHistory());
  watch(stream.streaming, current => current || conversations.loadList());

  watch(scroller, element => {
    if (element) scrollToBottom();
  });
  onUnmounted(stream.abortStream);

  return {
    feature,
    messages,
    messageGroups,
    pendingCount,
    scroller,
    nlRunning,
    scrollToBottom,
    runNl,
    executeAction,
    ...conversations,
    ...history,
    ...stream,
    ...manage,
    ...resend,
    conversations: conversations.conversations,
    currentConversationId: conversations.currentId,
    currentConversation: conversations.current,
    loadingConversations: conversations.loadingList,
    newConversation: conversations.create,
    selectConversation: conversations.select,
    renameConversation: conversations.rename,
    deleteConversation: conversations.remove,
    onScroll: () => onScroll(history.loadMore)
  };
}

export type AiConsoleState = ReturnType<typeof useAiConsole>;
