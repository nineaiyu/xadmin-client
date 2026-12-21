import { ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { aiAssistantApi, type AiConsoleMessage } from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 重发域（自 useAiConsoleManage 抽出）：编辑重发与替换式重新生成，
 * 共用「会话截断」（删除目标消息及之后全部消息再发送）的服务端语义。
 */
export function useAiConsoleResend({
  t,
  conversationId,
  messages,
  send,
  abortStream
}: {
  t: TFunction;
  conversationId: Ref<string>;
  messages: Ref<AiConsoleMessage[]>;
  send: (text: string) => void;
  abortStream: () => void;
}) {
  /** 截断操作进行中（防并发重复提交） */
  const resending = ref(false);

  function removeLocally(fromId: number) {
    messages.value.splice(
      0,
      messages.value.length,
      ...messages.value.filter(item => item.id < fromId)
    );
  }

  /** 截断会话（删除 fromId 及之后）后回填重发内容 */
  async function truncateAndResend(
    fromId: number,
    text: string
  ): Promise<boolean> {
    if (!conversationId.value || resending.value) return false;
    resending.value = true;
    try {
      abortStream();
      const res = await aiAssistantApi
        .truncateMessages(conversationId.value, fromId)
        .catch(normalizeError);
      if (!isSuccess(res)) {
        message(
          String((res as { detail?: string }).detail || t("results.failed")),
          { type: "warning" }
        );
        return false;
      }
      removeLocally(fromId);
      resending.value = false;
      send(text);
      return true;
    } finally {
      resending.value = false;
    }
  }

  /** 替换式重新生成：定位该回答前的用户提问，截断后重发 */
  async function regenerate(messageId: number): Promise<boolean> {
    const index = messages.value.findIndex(item => item.id === messageId);
    if (index < 0) return false;
    for (let i = index - 1; i >= 0; i -= 1) {
      const item = messages.value[i];
      if (item.role === "user") {
        return truncateAndResend(item.id, item.content);
      }
    }
    return false;
  }

  /** 编辑重发：截断该用户消息及之后，发送编辑后的内容 */
  async function editResend(messageId: number, text: string): Promise<boolean> {
    const content = text.trim();
    if (!content) return false;
    return truncateAndResend(messageId, content);
  }

  return { resending, regenerate, editResend };
}
