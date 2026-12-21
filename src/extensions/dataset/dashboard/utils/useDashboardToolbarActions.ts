import { computed, type Ref } from "vue";
import type { Router } from "vue-router";
import type { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import type {
  DashboardCard,
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useCardDialog } from "./useCardDialog";
import { useDashboardDelete } from "./useDashboardDelete";
import { useDashboardDialogs } from "./useDashboardDialogs";

type TFunction = ReturnType<typeof useI18n>["t"];
type UpdateDraft = (
  updater: (layout: DashboardCard[]) => DashboardCard[]
) => void;

/**
 * 仪表盘工具栏动作：卡片弹窗（确认后写入内存草稿）、仪表盘新建 / 设置 / 删除、
 * 跳转数据集目录。弹层实现各归其 composable，这里只保留页面级接线。
 */
export function useDashboardToolbarActions({
  t,
  router,
  view,
  edit
}: {
  t: TFunction;
  router: Router;
  view: {
    datasets: Ref<DatasetItem[]>;
    dashboards: Ref<DashboardItem[]>;
    current: Ref<DashboardItem | null>;
    /** 重载仪表盘清单（新建 / 删除后重新定位） */
    loadDashboards: () => Promise<void>;
    /** 把当前仪表盘 pk 写回地址栏 */
    syncDashboardQuery: () => void;
  };
  /** 卡片弹窗确认后的草稿更新入口 */
  edit: { updateDraft: UpdateDraft };
}) {
  const { openCardSettings, openCardDialog } = useCardDialog({
    t,
    datasets: view.datasets,
    updateDraft: edit.updateDraft
  });
  const dialogs = {
    t,
    dashboards: view.dashboards,
    current: view.current,
    reload: view.loadDashboards,
    syncQuery: view.syncDashboardQuery
  };
  const { openCreateDashboard, openDashboardSettings } =
    useDashboardDialogs(dialogs);
  const { removeDashboard } = useDashboardDelete(dialogs);

  const canManageDatasets = computed(() => hasAuth("list:DataDataset"));
  const goDatasetPage = () => {
    if (!canManageDatasets.value) return;
    // 护栏：URL 命名空间 /analysis/dataset/index ≠ 组件目录
    // extensions/dataset/dashboard/dataset/，靠 menu.json 种子（DataDataset）的显式映射存活，
    // 线上库菜单行已按该 path 落库。口径结论：保留映射，勿"顺手修齐"（改 URL 或
    // 移目录都会断链）；详见 xadmin-server/docs/guide/menu-maintenance.md
    router.push("/analysis/dataset/index");
  };

  return {
    openCardSettings,
    openCardDialog,
    openCreateDashboard,
    openDashboardSettings,
    removeDashboard,
    canManageDatasets,
    goDatasetPage
  };
}
