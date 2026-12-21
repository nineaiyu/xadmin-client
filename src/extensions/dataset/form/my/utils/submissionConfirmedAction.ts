import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import type { ConfirmOptions, useConfirm } from "@/hooks/useConfirm";

/**
 * 填报行级「确认 → 请求 → 成功提示/刷新」收口（自 formMySubmissionActions 抽出）：
 * 四个动作共用一套失败分支；确认文案由调用方按动作传入（各自动作词条不同）。
 */

type TFunction = ReturnType<typeof useI18n>["t"];
type Confirm = ReturnType<typeof useConfirm>;

/** 行级动作的请求结果（只关心业务码与可读 detail） */
export interface SubmissionActionResult {
  code?: number;
  detail?: unknown;
}

export async function runConfirmedSubmissionAction({
  t,
  confirm,
  refresh,
  confirmText,
  confirmOptions,
  request,
  successText
}: {
  t: TFunction;
  confirm: Confirm;
  refresh: () => void;
  confirmText: string;
  confirmOptions?: ConfirmOptions;
  request: () => Promise<SubmissionActionResult>;
  /** 成功提示词条（删除无成功提示） */
  successText?: string;
}): Promise<void> {
  if (!(await confirm(confirmText, confirmOptions))) return;
  // 异常归一为可读失败结果：请求异常不再产生 unhandled rejection
  const res = await request().catch(normalizeError);
  if (isSuccess(res)) {
    if (successText) message(t(successText), { type: "success" });
    refresh();
    return;
  }
  // 200 + 业务码非 1000：全局拦截器只处理 HTTP 层错误，业务失败必须显式提示
  message(String(res.detail || t("results.failed")), { type: "warning" });
}
