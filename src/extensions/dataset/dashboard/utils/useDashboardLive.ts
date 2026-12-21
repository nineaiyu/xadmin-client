import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import type {
  DashboardCard,
  DashboardItem
} from "@/extensions/dataset/api/dataset/datasets";
import type { CardImageHandle } from "./useCardImageExport";
import {
  REALTIME_REFRESH_SECONDS,
  useDashboardAutoRefresh
} from "./useDashboardAutoRefresh";
import {
  applyDashboardFrame,
  useDashboardChannel
} from "./useDashboardChannel";
import { useDashboardSnapshot } from "./useDashboardSnapshot";

/**
 * 仪表盘取数节奏与整盘导出：自动刷新档位、实时推送通道、快照导出。
 *
 * 三者共用「数据帧到达时刻」：推送帧也算一次取数，实时档据此判断是否需要
 * 本机回落重拉（无人值守挂屏场景不能因为推送断了就停在旧数据）。
 */
export function useDashboardLive({
  kiosk,
  route,
  view,
  edit,
  cardRefs
}: {
  kiosk: ComputedRef<boolean>;
  route: RouteLocationNormalizedLoaded;
  view: {
    current: Ref<DashboardItem | null>;
    refreshCards: (options?: { silent?: boolean }) => void;
  };
  edit: {
    editing: Ref<boolean>;
    layout: ComputedRef<DashboardCard[]>;
    rowRef: Ref<{ $el?: unknown } | undefined>;
  };
  cardRefs: Ref<Record<string, CardImageHandle | undefined>>;
}) {
  const dashboardDataFrameAt = ref(Date.now());
  const { seconds: autoRefreshSeconds } = useDashboardAutoRefresh({
    kiosk,
    requestedSeconds: route.query.refresh,
    // 定时刷新是无人值守路径：静默重拉（不闪整卡骨架），与实时推送帧的观感一致
    refresh: () => view.refreshCards({ silent: true }),
    lastFrameAt: dashboardDataFrameAt
  });

  /* ---------------- 实时推送（ws/dashboard/<pk>）：自动刷新「实时」档的取数替代 ---------------- */
  useDashboardChannel({
    // 编辑态预览不吃推送（草稿卡片与线上布局不同）；切盘由通道 watch 重连
    enabled: computed(
      () =>
        autoRefreshSeconds.value === REALTIME_REFRESH_SECONDS &&
        !edit.editing.value
    ),
    dashboardPk: computed(() => view.current.value?.pk ?? null),
    applyFrame: frame => applyDashboardFrame(frame, cardRefs.value),
    dataFrameAt: dashboardDataFrameAt
  });

  /** 快照导出：整盘卡片按页面布局合成单张 PNG（标题/时间戳/水印叠加） */
  const { exporting: exportingSnapshot, exportDashboardSnapshot } =
    useDashboardSnapshot({
      layout: edit.layout,
      current: view.current,
      cardRefs,
      rowEl: () => (edit.rowRef.value?.$el as HTMLElement | undefined) ?? null
    });

  return { autoRefreshSeconds, exportingSnapshot, exportDashboardSnapshot };
}
