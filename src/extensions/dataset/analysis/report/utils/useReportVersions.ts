import { ref, type ComputedRef, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  listReportVersions,
  type ReportDesign,
  type ReportItem
} from "@/extensions/dataset/api/dataset/analysis";
import type { DatasetItem } from "@/extensions/dataset/api/dataset/datasets";
import type { VersionHistoryRow } from "@/components/VersionHistoryDialog";
import { createReportVersionActions } from "./reportVersions";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 报表设计器的历史版本入口（自 designer.vue 抽出，行数门禁）。
 *
 * 版本列表由弹窗按需拉取（`loadVersions`），回滚动作走 reportVersions.ts；
 * 回滚成功即关闭弹窗并重拉明细表与组件卡（保存即记一版，回滚等于新增一版）。
 */
export function useReportVersions(deps: {
  t: TFunction;
  report: Ref<ReportItem | null>;
  dataset: Ref<DatasetItem | null>;
  design: Ref<ReportDesign>;
  saving: Ref<boolean>;
  dirty: Ref<boolean>;
  readonly: ComputedRef<boolean>;
  datasetMissing: Ref<boolean>;
  /** 回滚成功后重拉画布数据（明细表 + 组件卡） */
  refresh: () => void;
}) {
  const { t } = deps;
  const versionsVisible = ref(false);
  const { rollbackTo } = createReportVersionActions({
    t,
    report: deps.report,
    dataset: deps.dataset,
    design: deps.design,
    saving: deps.saving,
    dirty: deps.dirty,
    readonly: deps.readonly,
    datasetMissing: deps.datasetMissing
  });

  async function loadVersions(): Promise<VersionHistoryRow[]> {
    if (!deps.report.value) return [];
    const res = await listReportVersions(deps.report.value.pk);
    if (!isSuccess(res)) throw new Error(res.detail ?? "");
    return (res.data ?? []) as VersionHistoryRow[];
  }

  async function onRollback(version: number) {
    if (await rollbackTo(version)) {
      versionsVisible.value = false;
      deps.refresh();
    }
  }

  return { versionsVisible, loadVersions, onRollback };
}
