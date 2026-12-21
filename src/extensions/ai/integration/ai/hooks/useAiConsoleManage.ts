import { ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { aiAssistantApi, type AiConsoleMessage } from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 消息删除与回答反馈域（重发类见 useAiConsoleResend）：
 * 单条删除与 up/down/取消反馈，仅作用于当前用户的消息。
 */
export function useAiConsoleManage({
  t,
  messages
}: {
  t: TFunction;
  messages: Ref<AiConsoleMessage[]>;
}) {
  /** 删除操作进行中（防并发重复提交） */
  const managing = ref(false);

  async function deleteMessage(id: number): Promise<boolean> {
    if (managing.value) return false;
    managing.value = true;
    try {
      const res = await aiAssistantApi.deleteMessage(id).catch(normalizeError);
      if (!isSuccess(res)) {
        message(
          String((res as { detail?: string }).detail || t("results.failed")),
          { type: "warning" }
        );
        return false;
      }
      messages.value.splice(
        0,
        messages.value.length,
        ...messages.value.filter(item => item.id !== id)
      );
      return true;
    } finally {
      managing.value = false;
    }
  }

  /** 回答反馈：up / down / 空（取消） */
  async function setFeedback(
    messageId: number,
    value: "" | "up" | "down"
  ): Promise<boolean> {
    const res = await aiAssistantApi
      .feedback(messageId, value)
      .catch(normalizeError);
    if (!isSuccess(res) || !res.data) {
      message(
        String((res as { detail?: string }).detail || t("results.failed")),
        { type: "warning" }
      );
      return false;
    }
    const index = messages.value.findIndex(item => item.id === messageId);
    if (index >= 0) {
      messages.value[index] = {
        ...messages.value[index],
        feedback: (res.data as AiConsoleMessage).feedback ?? ""
      };
    }
    return true;
  }

  return { managing, deleteMessage, setFeedback };
}
