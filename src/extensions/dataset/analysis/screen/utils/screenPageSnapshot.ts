import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import type { SnapshotTile } from "@/utils/snapshotComposite";
import {
  collectScreenTiles,
  type CardRenderHandle,
  type PaneRenderHandle
} from "./screenExportFiles";

/**
 * 采样矩形：未旋转直接用包围盒；旋转元素用「布局尺寸 × 舞台缩放」
 * 还原未旋转矩形，中心取包围盒中心（旋转绕中心，中心不变）。
 */
function tileRect(
  el: Element | null,
  origin: DOMRect,
  rotate: number,
  stageScale: number
) {
  const rect = el?.getBoundingClientRect();
  if (!rect) return null;
  if (!rotate || !(el instanceof HTMLElement)) {
    return {
      x: rect.left - origin.left,
      y: rect.top - origin.top,
      width: rect.width,
      height: rect.height
    };
  }
  const width = el.offsetWidth * stageScale || rect.width;
  const height = el.offsetHeight * stageScale || rect.height;
  const centerX = rect.left + rect.width / 2 - origin.left;
  const centerY = rect.top + rect.height / 2 - origin.top;
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height
  };
}

/**
 * 页面布局快照的收集口径：按窗格 / 卡片在页面上的**实际矩形**采样，
 * 与仪表盘快照同一思路（所见即所得）。画布态先铺窗格底板再叠卡片；
 * 轮播态直接按卡片矩形摆放。窗格旋转按「布局尺寸 + 中心点」还原。
 */
export async function collectPageTiles(deps: {
  isCanvas: boolean;
  root: HTMLElement;
  currentCards: Pick<DashboardCard, "id" | "title" | "chart_type">[];
  cardRefs: Record<string, CardRenderHandle | undefined>;
  paneRefs: Record<string, PaneRenderHandle | null>;
  layoutPanes: { pk?: string; rotate?: number }[];
}): Promise<{ tiles: SnapshotTile[]; width: number; height: number }> {
  const origin = deps.root.getBoundingClientRect();
  // 自由画布整体等比缩放：布局尺寸需要乘这个系数才能落到视觉坐标
  const stageScale = deps.root.offsetWidth
    ? origin.width / deps.root.offsetWidth
    : 1;
  const tiles: SnapshotTile[] = [];
  let bottom = 0;
  const add = (tile: SnapshotTile, el: Element | null, rotate = 0) => {
    const rect = tileRect(el, origin, rotate, stageScale);
    if (!rect) return;
    tiles.push({ ...tile, ...rect, ...(rotate ? { rotate } : {}) });
    bottom = Math.max(bottom, rect.y + rect.height);
  };

  if (deps.isCanvas) {
    for (const pane of deps.layoutPanes) {
      if (!pane.pk) continue;
      const paneEl = deps.root.querySelector(`[data-pane-id="${pane.pk}"]`);
      const paneRect = tileRect(paneEl, origin, pane.rotate ?? 0, stageScale);
      if (!paneRect) continue;
      const rotate = pane.rotate ?? 0;
      // 窗格玻璃底板先铺，卡片内容再叠上去（同一绘制顺序）
      tiles.push({
        title: "",
        image: null,
        bare: true,
        ...paneRect,
        ...(rotate ? { rotate } : {})
      });
      bottom = Math.max(bottom, paneRect.y + paneRect.height);
      const handle = deps.paneRefs[pane.pk];
      if (!handle) continue;
      const items = handle.renderTiles
        ? await handle.renderTiles()
        : (await handle.renderImages()).map(item => ({
            title: item.title,
            image: item.image,
            cardId: item.cardId
          }));
      for (const item of items) {
        const cardEl = item.cardId
          ? paneEl?.querySelector(`[data-card-id="${item.cardId}"]`)
          : null;
        add(item, cardEl ?? paneEl, rotate);
      }
    }
  } else {
    const { tiles: collected } = await collectScreenTiles({
      isCanvas: false,
      currentCards: deps.currentCards,
      cardRefs: deps.cardRefs,
      paneRefs: {},
      layoutPanes: []
    });
    for (const item of collected) {
      const el = item.cardId
        ? deps.root.querySelector(`[data-card-id="${item.cardId}"]`)
        : null;
      add(item, el);
    }
  }
  return { tiles, width: origin.width, height: bottom };
}
