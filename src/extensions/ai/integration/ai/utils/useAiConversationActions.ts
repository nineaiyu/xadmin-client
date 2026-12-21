import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";

/**
 * 会话操作结果提示：重命名 / 删除的意图由导航组件收集，页面执行并回提示。
 *
 * 只在成功时提示——失败文案由会话域统一给出（含服务端 detail），避免双提示。
 */
export function useAiConversationActions(deps: {
  newConversation: () => Promise<boolean>;
  renameConversation: (id: string, title: string) => Promise<boolean>;
  deleteConversation: (id: string) => Promise<boolean>;
}) {
  const { t } = useI18n();

  /** 「新对话」：新建并选中会话（不破坏历史，多话题各自独立上下文） */
  async function onNewConversation() {
    const ok = await deps.newConversation();
    if (ok) message(t("ai.newConversationDone"), { type: "success" });
  }

  async function onRenameConversation(id: string, title: string) {
    const ok = await deps.renameConversation(id, title);
    if (ok) message(t("ai.renameDone"), { type: "success" });
  }

  async function onRemoveConversation(id: string) {
    const ok = await deps.deleteConversation(id);
    if (ok) message(t("ai.deleteConversationDone"), { type: "success" });
  }

  return { onNewConversation, onRenameConversation, onRemoveConversation };
}
