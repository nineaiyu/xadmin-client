import { isSuccess } from "@/api/types";
import type { useI18n } from "vue-i18n";
import { useConfirm } from "@/hooks/useConfirm";
import { message } from "@/utils/message";
import { aiProfileApi, type AiProfileItem } from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * AI 档案确认类动作（自 useAiProfileActions 抽出）：激活 / 停用 / 删除，
 * 统一「二次确认 → 执行 → 成功提示并刷新」口径；失败归一为可读提示，
 * 不把异常抛到全局（抽屉内触发的动作同样适用）。
 */
export function useAiProfileMutations({
  t,
  refresh
}: {
  t: TFunction;
  refresh: () => void;
}) {
  const confirm = useConfirm();

  const confirmThen = async (
    confirmText: string,
    action: () => Promise<{ code: number; detail?: string }>,
    doneText: string,
    danger = false
  ) => {
    if (
      !(await confirm(confirmText, {
        title: t("aiConfig.profileTitle"),
        danger
      }))
    ) {
      return;
    }
    const res = await action().catch(normalizeError);
    if (isSuccess(res)) {
      message(doneText, { type: "success" });
      refresh();
    } else if (res.detail) {
      message(String(res.detail), { type: "warning" });
    }
  };

  const activate = (row: AiProfileItem) =>
    confirmThen(
      t("aiConfig.activateConfirm"),
      () => aiProfileApi.activate(row.pk),
      t("aiConfig.activateDone")
    );

  const deactivate = (row: AiProfileItem) =>
    confirmThen(
      t("aiConfig.deactivateConfirm"),
      () => aiProfileApi.deactivate(row.pk),
      t("aiConfig.deactivateDone")
    );

  const removeProfile = (row: AiProfileItem) =>
    confirmThen(
      t("aiConfig.deleteConfirm"),
      () => aiProfileApi.destroy(row.pk),
      t("aiConfig.deleteDone"),
      true
    );

  return { activate, deactivate, removeProfile };
}
