import { ref } from "vue";
import { describe, expect, it } from "vitest";

import { createCanvasDropHandler } from "../dnd";
import {
  CANVAS_PADDING,
  PANE_DEFAULTS,
  gridMetrics,
  type PaneBox
} from "../layout";

/**
 * 组件库 → 栅格画布的拖放落点换算。
 *
 * 回归点：画布自身是滚动容器（窗格多于一屏时 `overflow: auto`），指针坐标必须补上
 * 已滚动的距离才是内容坐标——否则滚动画布后再拖放，窗格会落到偏上 / 偏左的格。
 */

/** 只保留 handler 用到的成员：滚动量 + 视口矩形 */
const canvasStub = (scrollTop: number, scrollLeft = 0) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollTop", {
    value: scrollTop,
    writable: true,
    configurable: true
  });
  Object.defineProperty(el, "scrollLeft", {
    value: scrollLeft,
    writable: true,
    configurable: true
  });
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1200, height: 600 }) as DOMRect;
  return el;
};

const dropEvent = (clientX: number, clientY: number) => {
  // DragEvent 继承 MouseEvent：构造 MouseEvent 后补 dataTransfer，
  // 单层下转型即可，无需 `as unknown as` 双重逃逸
  const event = new MouseEvent("drop", { clientX, clientY });
  Object.defineProperty(event, "dataTransfer", {
    value: { getData: () => JSON.stringify({ type: "text" }) }
  });
  return event as DragEvent;
};

/** 画布内容宽 1200 → 列步长 (1168 + 12) / 12；行步长 = 行高 + 行距 = 52 */
const METRICS = gridMetrics(1200);

function setup(scroll: { top?: number; left?: number } = {}) {
  const canvas = canvasStub(scroll.top ?? 0, scroll.left ?? 0);
  const drops: PaneBox[] = [];
  const handler = createCanvasDropHandler({
    canvasRef: ref(canvas),
    metrics: () => METRICS,
    addPane: (_type, _dashboard, at) => {
      if (at) drops.push(at);
    }
  });
  return { handler, drops };
}

describe("createCanvasDropHandler：落点格换算", () => {
  it("未滚动时按指针位置（扣除画布内边距）落格", () => {
    const { handler, drops } = setup();
    handler(dropEvent(CANVAS_PADDING + 4, CANVAS_PADDING + 4));

    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ x: 0, y: 0 });
    expect(drops[0]).toMatchObject(PANE_DEFAULTS.text);
  });

  it("画布纵向已滚动时落点跟着内容走（不落回滚动前的行）", () => {
    const { handler, drops } = setup();
    handler(dropEvent(CANVAS_PADDING + 4, CANVAS_PADDING + 4));
    expect(drops[0].y).toBe(0);

    // 向下滚 260px（5 行 × 52px）后再拖到同一视口位置
    const scrolled = setup({ top: 260 });
    scrolled.handler(dropEvent(CANVAS_PADDING + 4, CANVAS_PADDING + 4));
    expect(scrolled.drops[0].y).toBe(5);
  });

  it("画布横向已滚动时落点同样计入", () => {
    const { handler, drops } = setup({ left: 200 });
    handler(dropEvent(CANVAS_PADDING + 4, CANVAS_PADDING + 4));
    expect(drops[0].x).toBe(2);
  });
});
