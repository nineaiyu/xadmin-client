import { onMounted } from "vue";
import type { useI18n } from "vue-i18n";
import { syncSelectInputsA11y } from "@/utils/tableA11y";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 仪表盘首屏引导：并行拉清单与数据集目录；渲染后补两个下拉的可访问名
 * （EP el-select 没有 props 入口，与分页器下拉同一收口手法）。
 */
export function useDashboardBoot({
  t,
  loadDashboards,
  loadDatasets
}: {
  t: TFunction;
  loadDashboards: () => Promise<void>;
  loadDatasets: () => Promise<void>;
}) {
  onMounted(async () => {
    await Promise.all([loadDashboards(), loadDatasets()]);
    syncSelectInputsA11y(
      document.querySelector('[data-testid="dashboard-picker"]'),
      t("dashboard.pickDashboard")
    );
    syncSelectInputsA11y(
      document.querySelector('[data-testid="dashboard-auto-refresh"]'),
      t("dashboard.autoRefresh")
    );
  });
}
