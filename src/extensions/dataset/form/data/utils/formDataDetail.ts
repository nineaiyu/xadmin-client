import { h } from "vue";
import { isSuccess } from "@/api/types";
import { addDrawer } from "@/components/ReDrawer";
import { message } from "@/utils/message";
import SubmissionDetail from "../../components/SubmissionDetail.vue";
import type { FormDataItem } from "@/extensions/dataset/api/dataset/dform";
import type { useI18n } from "vue-i18n";

import { drawerSize } from "@/components/ReDialog/size";
type TFunction = ReturnType<typeof useI18n>["t"];

/** 数据详情抽屉（自 hook.tsx 抽出）：先取详情（列表契约不含 schema 快照 /
 *  审批轨迹），失败回落行数据并显式提示，不静默降级 */
export function createFormDataDetailOpener({
  t,
  retrieve
}: {
  t: TFunction;
  retrieve: (pk: string) => Promise<{
    code: number;
    data?: FormDataItem;
  } | null>;
}) {
  return async (row: FormDataItem) => {
    const res = await retrieve(row.pk).catch(() => null);
    if (!res || !isSuccess(res)) {
      // 回落列表行数据（无 schema 快照 / 审批轨迹）：显式提示，不静默降级
      message(t("dform.detailFallback"), { type: "info" });
    }
    const detail = res && isSuccess(res) ? (res.data ?? row) : row;
    addDrawer({
      title: `${detail.form_name} - ${String(detail.pk).slice(0, 8).toUpperCase()}`,
      size: drawerSize("md"),
      destroyOnClose: true,
      closeOnClickModal: true,
      hideFooter: true,
      // 已由 form-data 端点取全量（含掩码口径）：组件不再二次请求
      props: { row: detail, fetchDetail: false },
      contentRenderer: () => h(SubmissionDetail)
    });
  };
}
