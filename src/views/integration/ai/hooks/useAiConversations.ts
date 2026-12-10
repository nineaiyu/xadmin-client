import { computed, ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  aiAssistantApi,
  type AiConsoleFeature,
  type AiConversationItem
} from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

type TFunction = ReturnType<typeof useI18n>["t"];

/** AI 控制台会话域：多话题会话列表与当前会话选择（发送归属后端 resolve，首个提问自动建会话）。 */
export function useAiConversations({
  t,
  feature
}: {
  t: TFunction;
  feature: Ref<AiConsoleFeature>;
}) {
  const conversations = ref<AiConversationItem[]>([]);
  const currentId = ref<string>("");
  const loadingList = ref(false);

  const current = computed(
    () => conversations.value.find(item => item.id === currentId.value) ?? null
  );

  async function loadList(): Promise<string> {
    loadingList.value = true;
    try {
      const res = await aiAssistantApi
        .conversations(feature.value)
        .catch(normalizeError);
      if (isSuccess(res) && res.data) {
        conversations.value = res.data.results ?? [];
        if (!conversations.value.some(item => item.id === currentId.value)) {
          currentId.value = conversations.value[0]?.id ?? "";
        }
      }
      return currentId.value;
    } finally {
      loadingList.value = false;
    }
  }

  const select = (id: string) => (currentId.value = id);

  async function create(): Promise<boolean> {
    const res = await aiAssistantApi
      .saveConversation({ feature: feature.value })
      .catch(normalizeError);
    if (!isSuccess(res) || !res.data) {
      message(
        String(
          (res as { detail?: string }).detail || t("ai.newConversationFailed")
        ),
        { type: "warning" }
      );
      return false;
    }
    currentId.value = res.data.id;
    await loadList();
    return true;
  }

  async function rename(id: string, title: string): Promise<boolean> {
    const res = await aiAssistantApi
      .saveConversation({ feature: feature.value, id, title })
      .catch(normalizeError);
    if (!isSuccess(res)) {
      message(
        String((res as { detail?: string }).detail || t("ai.renameFailed")),
        { type: "warning" }
      );
      return false;
    }
    await loadList();
    return true;
  }

  async function remove(id: string): Promise<boolean> {
    const res = await aiAssistantApi
      .deleteConversation(id)
      .catch(normalizeError);
    if (!isSuccess(res)) {
      message(
        String(
          (res as { detail?: string }).detail ||
            t("ai.deleteConversationFailed")
        ),
        { type: "warning" }
      );
      return false;
    }
    await loadList();
    return true;
  }

  return {
    conversations,
    currentId,
    current,
    loadingList,
    loadList,
    select,
    create,
    rename,
    remove
  };
}
