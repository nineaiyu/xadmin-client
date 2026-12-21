import { ref } from "vue";
import type { Ref } from "vue";
import type { RouteLocationNormalizedLoaded, Router } from "vue-router";
import type {
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { copyText } from "@/utils/clipboard";
import {
  buildDashboardShareUrl,
  syncDashboardQuery as syncQuery
} from "./dashboardViewState";
import { createDashboardLoaders } from "./dashboardViewLoaders";

type Translate = (key: string) => string;
type SwitchGuard = () => boolean | void | Promise<boolean | void>;

/** 仪表盘展示态：清单加载 / 当前选中 / 分享定位 / 数据集目录 / 卡片刷新信号（切盘经 setSwitchGuard 通知编辑态收口） */
export function useDashboardView(options: {
  t: Translate;
  route: RouteLocationNormalizedLoaded;
  router: Router;
}) {
  const { t, route, router } = options;
  const dashboards = ref<DashboardItem[]>([]);
  const current = ref<DashboardItem | null>(null);
  const loading = ref(false);
  const loadFailed = ref(false);
  const loadError = ref("");
  const datasets = ref<DatasetItem[]>([]);
  /** 卡片刷新信号：自增经 refreshToken prop 下发，ChartCard 原位重拉（不销毁 ECharts 实例） */
  const refreshKey = ref(0);
  /** 刷新是否静默（随 refreshKey 同帧下发）：自动刷新 / 轮询不闪骨架，手动刷新保留 */
  const refreshSilent = ref(false);
  let switchGuard: SwitchGuard | null = null;
  const refreshCards = (options?: { silent?: boolean }) => {
    refreshSilent.value = Boolean(options?.silent);
    refreshKey.value += 1;
  };

  /** 切换仪表盘前的收口钩子（编辑态注册：草稿有改动时先确认，放弃草稿才放行） */
  const setSwitchGuard = (guard: SwitchGuard) => {
    switchGuard = guard;
  };

  const { loadDashboards, loadDatasets } = createDashboardLoaders({
    t,
    route,
    router,
    dashboards,
    current,
    loading,
    loadFailed,
    loadError,
    datasets
  });

  /** 选中仪表盘并把 pk 写回地址栏（分享即复制当前 URL） */
  const selectDashboard = async (pk: string) => {
    if ((await switchGuard?.()) === false) return;
    current.value = dashboards.value.find(item => item.pk === pk) ?? null;
    syncQuery(router, route, current.value?.pk);
  };

  /** 复制当前仪表盘视图链接（同角色内有权限者打开即定位到该仪表盘） */
  const shareDashboard = async () => {
    if (!current.value) return;
    // 用 router.resolve 生成地址，自动适配 hash / h5 两种路由模式
    const shareUrl = buildDashboardShareUrl(
      router,
      route,
      current.value.pk,
      window.location.origin
    );
    syncQuery(router, route, current.value.pk);
    await copyText(shareUrl, { failureFallbackText: shareUrl });
  };

  const datasetName = (pk: string) =>
    datasets.value.find(item => item.pk === pk)?.name ?? pk;

  return {
    current: current as Ref<DashboardItem | null>,
    dashboards: dashboards as Ref<DashboardItem[]>,
    datasetName,
    datasets,
    loadDashboards,
    loadDatasets,
    loading,
    loadFailed,
    loadError,
    refreshCards,
    refreshKey,
    refreshSilent,
    selectDashboard,
    setSwitchGuard,
    shareDashboard,
    syncDashboardQuery: () => syncQuery(router, route, current.value?.pk)
  };
}
