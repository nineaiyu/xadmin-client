import { h, ref } from "vue";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import SubmitApproversDialog from "../components/SubmitApproversDialog.vue";
import type { SubmissionItem } from "@/extensions/dataset/api/dataset/dform";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 提交草稿 / 驳回重提的统一入口：绑定流程含「发起人自选」节点时先弹选人框，
 * 选择结果随动作透传（node_assignees）；无自选节点时直接执行并返回动作结果
 * （保持既有调用方 await 语义）。
 */
export function withNodeAssignees<T>(
  t: TFunction,
  row: SubmissionItem,
  action: (nodeAssignees?: Record<string, string[]>) => T
): T | void {
  if (!row.select_nodes?.length) {
    return action();
  }
  const dialogRef = ref<InstanceType<typeof SubmitApproversDialog>>();
  addDialog({
    title: t("systemApprovalInstance.selectApproversTitle"),
    width: dialogSize("md"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () =>
      h(SubmitApproversDialog, {
        ref: dialogRef,
        selectNodes: row.select_nodes ?? []
      }),
    beforeSure: done => {
      const payload = dialogRef.value?.getNodeAssignees();
      if (!payload) return;
      done();
      action(payload);
    }
  });
}
