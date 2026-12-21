import { h } from "vue";
import { addDrawer } from "@/components/ReDrawer";
import { message } from "@/utils/message";
import { submissionApi } from "@/extensions/dataset/api/dataset/dform";
import { approvalInstanceApi } from "@/api/approval/approvalFlow";
import SubmissionDetail from "../../components/SubmissionDetail.vue";
import type { useConfirm } from "@/hooks/useConfirm";
import type { SubmissionItem } from "@/extensions/dataset/api/dataset/dform";
import type { useI18n } from "vue-i18n";

import { drawerSize } from "@/components/ReDialog/size";
import { runConfirmedSubmissionAction } from "./submissionConfirmedAction";
import { withNodeAssignees } from "./openSubmitApprovers";
type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 填报行级动作（自 useFormMyActions.ts 抽出）：详情抽屉、删除、提交草稿、
 * 驳回后重新提交。确认/请求/提示收口见 submissionConfirmedAction.ts。
 */
export function createSubmissionActions({
  t,
  refresh,
  confirm
}: {
  t: TFunction;
  refresh: () => void;
  confirm: ReturnType<typeof useConfirm>;
}) {
  const run = (
    options: Omit<
      Parameters<typeof runConfirmedSubmissionAction>[0],
      "t" | "confirm" | "refresh"
    >
  ) => runConfirmedSubmissionAction({ t, confirm, refresh, ...options });

  /** 提交详情抽屉：字段明细 + 审批轨迹（只读） */
  const openDetail = (row: SubmissionItem) => {
    addDrawer({
      title: `${row.form_name} - ${String(row.pk).slice(0, 8).toUpperCase()}`,
      size: drawerSize("md"),
      destroyOnClose: true,
      closeOnClickModal: true,
      hideFooter: true,
      props: { row },
      contentRenderer: () => h(SubmissionDetail)
    });
  };

  const remove = (row: SubmissionItem) =>
    run({
      confirmText: t("dform.removeConfirm", { name: row.form_name }),
      confirmOptions: { danger: true, draggable: true },
      request: () => submissionApi.destroy(row.pk)
    });

  /** 提交草稿（仅草稿态）：服务端按 schema 严格校验后进入审批/直接生效 */
  const submitDraft = (row: SubmissionItem) =>
    withNodeAssignees(t, row, nodeAssignees =>
      run({
        confirmText: t("dform.submitConfirm", { name: row.form_name }),
        confirmOptions: { type: "warning" },
        request: () =>
          nodeAssignees
            ? submissionApi.submit(row.pk, undefined, nodeAssignees)
            : submissionApi.submit(row.pk),
        successText: "dform.submitDraftOk"
      })
    );

  /** 撤回审批中的填报：走流程实例 cancel（申请人本人），状态经信号回写 */
  const cancel = async (row: SubmissionItem) => {
    if (!row.instance) {
      message(t("dform.withdrawNoInstance"), { type: "warning" });
      return;
    }
    await run({
      confirmText: t("dform.withdrawConfirm", { name: row.form_name }),
      confirmOptions: { type: "warning" },
      request: () => approvalInstanceApi.cancel(row.instance!),
      successText: "dform.withdrawOk"
    });
  };

  /** 重新提交被驳回的填报（仅申请人、仅驳回态：按当前数据重新发起流程实例） */
  const resubmit = (row: SubmissionItem) =>
    withNodeAssignees(t, row, nodeAssignees =>
      run({
        confirmText: t("dform.resubmitConfirm", { name: row.form_name }),
        confirmOptions: { type: "warning" },
        request: () =>
          nodeAssignees
            ? submissionApi.resubmit(row.pk, nodeAssignees)
            : submissionApi.resubmit(row.pk),
        successText: "dform.resubmitOk"
      })
    );

  return { openDetail, remove, submitDraft, resubmit, cancel };
}
