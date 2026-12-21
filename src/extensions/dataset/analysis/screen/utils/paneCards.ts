import { computed, ref, type ComputedRef } from "vue";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import type { ExportedImage } from "@/utils/imageExport";
import type { CollectedTile } from "./screenExportFiles";
import { collectHandle } from "./handleRefs";

/** ChartCard 组件句柄：loadData 刷新 + applyData 帧注入 + renderImage 图片导出 + snapshotValue 快照文本 */
type CardHandle = {
  /** silent=true 时不闪骨架（定时 / 远程刷新路径；设计器手动刷新不传） */
  loadData?: (_options?: { silent?: boolean }) => void;
  applyData?: (_entry: {
    kind?: string;
    data?: unknown;
    detail?: string;
  }) => Promise<void> | void;
  renderImage?: (_options?: {
    backgroundColor?: string;
  }) => Promise<ExportedImage | null>;
  /** 数字 / 指标卡的当前展示值（无图表位图时用于快照长图） */
  snapshotValue?: () => string;
};

/** 快照的单卡内容（与导出收集器同一类型口径） */
export type PaneSnapshotTile = CollectedTile;

/**
 * 窗格内卡片的数据动作契约（自 ScreenPane 抽出，行数门禁）。
 *
 * 指标卡窗格 → 合成卡（复用 ChartCard 的取数/WS 注入内核；card id 即窗格 pk，
 * 与服务端 screen_data 对 metric 窗格的合成口径一致）。「实际持有卡片的清单」
 * = 仪表盘窗格取 cards / 指标卡取合成卡，刷新 / 注入 / 导出共用同一口径。
 */
export function usePaneCards(deps: {
  pane: ComputedRef<ScreenLayoutPane>;
  cards: ComputedRef<DashboardCard[] | undefined>;
  paneTitle: ComputedRef<string>;
}) {
  const cardRefs = ref<Record<string, CardHandle | undefined>>({});
  // 卡列表变化 / 卸载时模板 ref 以 null 回调：删除失效句柄（口径见 collectHandle）
  const setCardRef = (cardId: string) => collectHandle(cardRefs, cardId);

  const metricCard = computed<DashboardCard | null>(() => {
    const pane = deps.pane.value;
    if (pane.type !== "metric" || !pane.dataset) return null;
    // 窗格保存的分组 / 时间桶原样透传（服务端 WS 推送按其出数）；未配置时保持无分组单值
    const grouping = pane as Partial<DashboardCard>;
    return {
      id: pane.pk,
      dataset: pane.dataset,
      title: deps.paneTitle.value || "",
      chart_type: "metric",
      metric: pane.metric ?? "count",
      value_field: pane.value_field ?? "",
      group_by: grouping.group_by,
      date_trunc: grouping.date_trunc
    };
  });

  const innerCards = computed<DashboardCard[]>(() =>
    deps.pane.value.type === "metric"
      ? metricCard.value
        ? [metricCard.value]
        : []
      : (deps.cards.value ?? [])
  );

  /** 刷新可见卡片：silent=true 不闪骨架（轮询 / 远程刷新），设计器手动刷新保留加载反馈 */
  const refresh = (silent = false) => {
    const options = silent ? { silent: true } : undefined;
    for (const card of innerCards.value)
      cardRefs.value[card.id]?.loadData?.(options);
  };

  /** 注入单卡数据帧（screen_data 推送通道）：窗格持有该卡时渲染并返回 true */
  const applyCardData = (
    cardId: string,
    entry: { kind?: string; data?: unknown; detail?: string }
  ) => {
    if (!innerCards.value.some(card => card.id === cardId)) return false;
    void cardRefs.value[cardId]?.applyData?.(entry);
    return true;
  };

  /** 逐卡渲染图片（投屏导出 ZIP 用；非图表卡返回 null 由调用方计入跳过数） */
  const renderImages = async () => {
    const images: { cardId: string; title: string; image: ExportedImage }[] =
      [];
    for (const card of innerCards.value) {
      const image = await cardRefs.value[card.id]?.renderImage?.();
      if (image) images.push({ cardId: card.id, title: card.title, image });
    }
    return images;
  };

  /** 逐卡快照内容（长图用）：图表取位图，数字 / 指标卡取展示值文本，不静默丢卡 */
  const renderTiles = async (): Promise<PaneSnapshotTile[]> => {
    const tiles: PaneSnapshotTile[] = [];
    for (const card of innerCards.value) {
      const handle = cardRefs.value[card.id];
      // 透明底：图表直接叠在大屏画布上，不出现与页面割裂的灰色图块
      const image =
        (await handle?.renderImage?.({
          backgroundColor: "transparent"
        })) ?? null;
      const numeric =
        card.chart_type === "number" || card.chart_type === "metric";
      tiles.push({
        cardId: card.id,
        title: card.title,
        image,
        text: !image && numeric ? (handle?.snapshotValue?.() ?? "") : undefined,
        textKind: !image && numeric ? "value" : undefined
      });
    }
    return tiles;
  };

  return {
    setCardRef,
    innerCards,
    refresh,
    applyCardData,
    renderImages,
    renderTiles
  };
}
