import { ref } from "vue";
import { isSuccess } from "@/api/types";
import type { useI18n } from "vue-i18n";
import { handleOperation } from "@/components/RePlusPage";
import {
  knowledgeApi,
  type KnowledgeDocumentItem
} from "@/extensions/ai/api/ai/knowledge";
import { useConfirm } from "@/hooks/useConfirm";
import { usePrompt } from "@/hooks/useMessageBox";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

export type KnowledgeRow = KnowledgeDocumentItem & { is_active: boolean };

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 单文档处置（自 useKnowledgeActions 抽出）：启用/停用与删除（仅上传来源，
 * 执行前二次确认，分块级联清理）。
 */
export function useKnowledgeDocument({
  t,
  refresh
}: {
  t: TFunction;
  refresh: () => void;
}) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  /** 启停执行中的文档 pk：防重复提交（启停会重建/移除分块） */
  const togglingPk = ref("");

  const toggleActive = async (row: KnowledgeRow) => {
    if (togglingPk.value) return;
    togglingPk.value = row.pk;
    // 异常归一为可读失败结果：启停失败（分块重建被拒等）需给出可读原因
    const res = await knowledgeApi
      .partialUpdate(row.pk, {
        is_active: !row.is_active
      })
      .catch(normalizeError);
    if (isSuccess(res)) {
      message(t("aiKnowledge.toggleDone"), { type: "success" });
      refresh();
    } else if (res.detail) {
      message(String(res.detail), { type: "warning" });
    }
    togglingPk.value = "";
  };

  const removeDocument = (row: KnowledgeRow) => {
    handleOperation({
      t,
      // 成功文案用本页「已删除」口径，关闭框架默认成功提示，避免两次 toast
      showSuccessMsg: false,
      apiReq: knowledgeApi.destroy(row.pk),
      success() {
        message(t("aiKnowledge.deleteDone"), { type: "success" });
        refresh();
      }
    });
  };

  const confirmRemove = (row: KnowledgeRow) => {
    confirm(t("aiKnowledge.deleteConfirm"), {
      title: t("buttons.delete"),
      danger: true
    }).then(ok => {
      if (ok) removeDocument(row);
    });
  };

  /** 修改分类（自由文本分组；空串 = 未分类）——抽屉「分类」维护入口 */
  const updateCategory = async (row: KnowledgeRow) => {
    const input = await prompt(
      t("aiKnowledge.editCategoryPrompt"),
      t("aiKnowledge.editCategory"),
      {
        inputValue: String(row.category ?? ""),
        inputPlaceholder: t("aiKnowledge.categoryPlaceholder")
      }
    );
    if (!input) return;
    const category = input.value.trim();
    if (category === String(row.category ?? "")) return;
    const res = await knowledgeApi
      .partialUpdate(row.pk, { category })
      .catch(normalizeError);
    if (isSuccess(res)) {
      message(t("aiKnowledge.editCategoryDone"), { type: "success" });
      refresh();
    } else if (res.detail) {
      message(String(res.detail), { type: "warning" });
    }
  };

  return { toggleActive, confirmRemove, togglingPk, updateCategory };
}
