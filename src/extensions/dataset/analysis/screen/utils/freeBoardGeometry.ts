import type { Box } from "@/components/ReResize";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import {
  clampDeltaToDesign,
  selectionBounds,
  type FreeRect
} from "./freeSelect";
import type { FreeDesign } from "./freeLayout";

/** 指针坐标 → 画布内数据坐标（先减画布矩形起点、再除以缩放因子） */
export function eventToCanvasPoint(
  event: PointerEvent | DragEvent,
  canvas: HTMLElement | undefined,
  zoom: number
): { x: number; y: number } {
  if (!canvas) return { x: 0, y: 0 };
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / zoom,
    y: (event.clientY - rect.top) / zoom
  };
}

/** 起手快照：组内各窗格的盒模型 + 选区包围盒（组夹取以此为基准） */
export function groupSnapshot(
  panes: ScreenLayoutPane[],
  selection: string[]
): { boxes: Record<string, Box>; bounds: FreeRect } {
  const boxes: Record<string, Box> = {};
  for (const pane of panes) {
    if (selection.includes(pane.pk)) {
      boxes[pane.pk] = { x: pane.x, y: pane.y, w: pane.w, h: pane.h };
    }
  }
  return {
    boxes,
    bounds: selectionBounds(panes, selection) ?? { x: 0, y: 0, w: 0, h: 0 }
  };
}

/**
 * 整组夹取（调用方已持有起手快照的包围盒）：夹取实现在
 * `freeSelect.clampDeltaToDesign`，此处只保留「按 bounds 调用」的导出面
 * （手势层在 `freeBoardSnap` 中以起手快照的 bounds 调用）。
 */
export function clampGroupDelta(
  bounds: FreeRect,
  design: FreeDesign,
  dx: number,
  dy: number
): { dx: number; dy: number } {
  return clampDeltaToDesign(bounds, design, dx, dy);
}

/** 按位移平移整组盒模型（保持组内相对位置） */
export function offsetGroupBoxes(
  boxes: Record<string, Box>,
  dx: number,
  dy: number
): Record<string, Box> {
  const next: Record<string, Box> = {};
  for (const [key, box] of Object.entries(boxes)) {
    next[key] = { ...box, x: box.x + dx, y: box.y + dy };
  }
  return next;
}
