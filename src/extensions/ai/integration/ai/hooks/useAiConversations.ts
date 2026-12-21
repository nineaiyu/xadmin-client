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

/**
 * 失败提示：业务失败与网络异常统一给可读文案（传输层错误已由 http 层提示）。
 * 兜底文案由调用方传入已翻译文本，保持 t() 的 key 在调用点可静态解析。
 */
const notifyFailure = (res: { detail?: string }, fallback: string) =>
  message(String(res.detail || fallback), { type: "warning" });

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
  /** 列表请求序号：快速切换入口只采纳最新响应（旧入口的会话不得挂到新入口下） */
  let listSeq = 0;

  const current = computed(
    () => conversations.value.find(item => item.id === currentId.value) ?? null
  );

  async function loadList(): Promise<string> {
    const ticket = ++listSeq;
    loadingList.value = true;
    try {
      const res = await aiAssistantApi
        .conversations(feature.value)
        .catch(normalizeError);
      if (ticket !== listSeq) return currentId.value;
      if (isSuccess(res) && res.data) {
        conversations.value = res.data.results ?? [];
        if (!conversations.value.some(item => item.id === currentId.value)) {
          currentId.value = conversations.value[0]?.id ?? "";
        }
      }
      return currentId.value;
    } finally {
      if (ticket === listSeq) loadingList.value = false;
    }
  }

  const select = (id: string) => (currentId.value = id);

  /** 新建在途：双击「新对话」会建出两个空会话并各弹一次成功提示 */
  const creating = ref(false);

  async function create(): Promise<boolean> {
    if (creating.value) return false;
    creating.value = true;
    try {
      const res = await aiAssistantApi
        .saveConversation({ feature: feature.value })
        .catch(normalizeError);
      if (!isSuccess(res) || !res.data) {
        notifyFailure(res, t("ai.newConversationFailed"));
        return false;
      }
      currentId.value = res.data.id;
      await loadList();
      return true;
    } finally {
      creating.value = false;
    }
  }

  async function rename(id: string, title: string): Promise<boolean> {
    const res = await aiAssistantApi
      .saveConversation({ feature: feature.value, id, title })
      .catch(normalizeError);
    if (!isSuccess(res)) {
      notifyFailure(res, t("ai.renameFailed"));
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
      notifyFailure(res, t("ai.deleteConversationFailed"));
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
