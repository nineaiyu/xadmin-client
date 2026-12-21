import { ref, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { ReportDesignComponent } from "@/extensions/dataset/api/dataset/analysis";
import type { DatasetItem } from "@/extensions/dataset/api/dataset/datasets";
import type ReportTablePreview from "../components/ReportTablePreview.vue";
import { createComponentCardMemo } from "./design";

/** 组件卡句柄：模板 ref 收集 ChartCard（refreshData 逐卡重拉） */
type CardHandle = { loadData?: () => void };

/**
 * 报表设计器的明细表 / 组件卡句柄与刷新（自 designer.vue 抽出，行数门禁）。
 *
 * 明细表与组件卡都靠模板 ref 暴露取数句柄：刷新时逐个重拉，已删除组件的旧句柄
 * 不再继续发取数请求；组件 → 卡片对象按 id 记忆化，未变化的组件保持同一引用，
 * 避免 ChartCard 的 props 变更触发全量重拉。
 */
export function useReportDesignerCards(deps: {
  dataset: Ref<DatasetItem | null>;
  components: ComputedRef<ReportDesignComponent[]>;
}) {
  const { t } = useI18n();
  const tableRef = ref<InstanceType<typeof ReportTablePreview>>();
  const cardRefs = ref<Record<string, CardHandle | null>>({});
  const setCardRef = (id: string) => (el: unknown) => {
    const handle = el as CardHandle | null;
    if (handle) cardRefs.value[id] = handle;
    else delete cardRefs.value[id];
  };

  const refreshData = () => {
    tableRef.value?.load?.();
    // 只刷新当前设计里的组件：已删除组件的旧句柄不能继续发取数请求
    deps.components.value.forEach(component => {
      cardRefs.value[component.id]?.loadData?.();
    });
  };

  const componentTitle = (component: ReportDesignComponent) =>
    component.title ||
    t(
      `dataReport.component${component.type[0].toUpperCase()}${component.type.slice(1)}`
    );

  const componentCard = createComponentCardMemo(
    () => deps.dataset.value?.pk ?? "",
    componentTitle
  );

  return { tableRef, setCardRef, refreshData, componentTitle, componentCard };
}
