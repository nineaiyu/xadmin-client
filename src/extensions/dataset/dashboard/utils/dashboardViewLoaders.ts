import type { Ref } from "vue";
import type { RouteLocationNormalizedLoaded, Router } from "vue-router";
import type {
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { message } from "@/utils/message";
import {
  fetchDashboardDatasets,
  fetchDashboardList,
  resolveInitialDashboard,
  syncDashboardQuery
} from "./dashboardViewState";

type Translate = (key: string) => string;

/**
 * 仪表盘展示态的取数接线（自 useDashboardView 抽出，行为不变）：
 * 清单全量加载 + ?pk= 分享定位，数据集下拉失败显式告警不阻塞主链路。
 */
export function createDashboardLoaders(options: {
  t: Translate;
  route: RouteLocationNormalizedLoaded;
  router: Router;
  dashboards: Ref<DashboardItem[]>;
  current: Ref<DashboardItem | null>;
  loading: Ref<boolean>;
  loadFailed: Ref<boolean>;
  loadError: Ref<string>;
  datasets: Ref<DatasetItem[]>;
}) {
  const { t, route, router, dashboards, current } = options;
  const { loading, loadFailed, loadError, datasets } = options;

  const loadDashboards = async () => {
    loading.value = true;
    loadFailed.value = false;
    loadError.value = "";
    try {
      // fetchAllRows：下拉与 ?pk= 分享定位必须覆盖全量仪表盘——只取首页 20 条
      // 会让超出分页的仪表盘在下拉里缺失、分享定位静默回落（与 loadDatasets 同口径）
      dashboards.value = await fetchDashboardList();
      if (!current.value && dashboards.value.length > 0) {
        // 分享链接定位：?pk=<仪表盘主键> 命中则直接打开对应仪表盘
        const sharedPk =
          typeof route.query.pk === "string" ? route.query.pk : "";
        current.value = resolveInitialDashboard(dashboards.value, sharedPk);
        // 首次落地即写回地址栏，分享时无需依赖异步 replace 完成
        syncDashboardQuery(router, route, current.value?.pk);
      }
    } catch {
      // 清单失败不能伪装成「暂无仪表盘」：给错误态与重试入口
      loadFailed.value = true;
      loadError.value = t("dashboard.loadFailed");
    } finally {
      loading.value = false;
    }
  };

  const loadDatasets = async () => {
    // 数据集下拉失败不阻塞主链路：显式提示（此前未捕获，失败无感知）
    const rows = await fetchDashboardDatasets();
    if (!rows) {
      message(t("dashboard.datasetsLoadFailed"), { type: "warning" });
      return;
    }
    datasets.value = rows;
  };

  return { loadDashboards, loadDatasets };
}
