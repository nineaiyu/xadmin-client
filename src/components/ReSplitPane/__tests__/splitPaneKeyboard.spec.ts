import { afterEach, describe, expect, it } from "vitest";

import {
  SPLIT_SET,
  mountPane,
  pressKey,
  settle,
  unmountAll,
  type PaneFixture
} from "./splitPaneHarness";

/** 一次按键后的三类通知：受控回写 / resize / 拖拽结束 */
const expectNotified = (pane: PaneFixture, value: number) => {
  expect(pane.events("update:percent")).toEqual([[value]]);
  expect(pane.events("resize")).toEqual([[value]]);
  expect(pane.events("drag-end")).toEqual([[value]]);
};

describe("ReSplitPane 键盘调比例（左右分栏）", () => {
  afterEach(unmountAll);

  it("左右方向键每次调 1%：左减右加，并阻止默认行为", async () => {
    const pane = mountPane();

    const left = pressKey(pane.separator, { key: "ArrowLeft" });
    await settle();
    expect(left.defaultPrevented).toBe(true);
    expectNotified(pane, 59);

    pressKey(pane.separator, { key: "ArrowRight" });
    await settle();
    expect(pane.events("update:percent")).toEqual([[59], [60]]);
  });

  it("按住 Shift 把步长放大到 5%", async () => {
    const pane = mountPane();

    pressKey(pane.separator, { key: "ArrowLeft", shiftKey: true });
    await settle();

    expectNotified(pane, 55);
  });

  it("Home / End 直达两侧的最小允许位", async () => {
    const pane = mountPane();

    pressKey(pane.separator, { key: "Home" });
    await settle();
    expectNotified(pane, 10);

    pressKey(pane.separator, { key: "End" });
    await settle();
    expect(pane.events("update:percent")).toEqual([[10], [90]]);
  });

  it("越过边界的取值夹取到 [最小值, 100 − 最小值]，夹取后照常通知", async () => {
    const pane = mountPane({ percent: 10 });

    pressKey(pane.separator, { key: "ArrowLeft" });
    await settle();
    expectNotified(pane, 10);

    const edge = mountPane({ percent: 90 });
    pressKey(edge.separator, { key: "ArrowRight", shiftKey: true });
    await settle();
    expectNotified(edge, 90);
  });

  it("Enter / 空格恢复默认比例：四类通知都带默认值", async () => {
    const pane = mountPane();

    const enter = pressKey(pane.separator, { key: "Enter" });
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(pane.events("update:percent")).toEqual([[40]]);
    expect(pane.events("resize")).toEqual([[40]]);
    expect(pane.events("reset")).toEqual([[40]]);
    expect(pane.events("drag-end")).toEqual([[40]]);

    pressKey(pane.separator, { key: " " });
    await settle();
    expect(pane.events("reset")).toEqual([[40], [40]]);
  });

  it("未映射的按键不处理，也不阻止默认行为", async () => {
    const pane = mountPane();

    for (const key of ["a", "ArrowUp", "ArrowDown", "Escape"]) {
      expect(pressKey(pane.separator, { key }).defaultPrevented).toBe(false);
    }
    await settle();

    expect(pane.events("update:percent")).toEqual([]);
    expect(pane.events("resize")).toEqual([]);
    expect(pane.events("drag-end")).toEqual([]);
    expect(pane.events("reset")).toEqual([]);
  });

  it("分隔条的无障碍属性跟随比例与方向", async () => {
    const pane = mountPane();
    const attrs = () => ({
      role: pane.separator.getAttribute("role"),
      orientation: pane.separator.getAttribute("aria-orientation"),
      min: pane.separator.getAttribute("aria-valuemin"),
      max: pane.separator.getAttribute("aria-valuemax"),
      now: pane.separator.getAttribute("aria-valuenow")
    });
    expect(attrs()).toEqual({
      role: "separator",
      orientation: "vertical",
      min: "0",
      max: "100",
      now: "60"
    });

    pressKey(pane.separator, { key: "ArrowLeft" });
    await settle();
    expect(attrs().now).toBe("59");

    // 当前值取整展示，不暴露两位小数的拖拽精度
    expect(
      mountPane({ percent: 33.33 }).separator.getAttribute("aria-valuenow")
    ).toBe("33");
  });
});

describe("ReSplitPane 键盘调比例（上下分栏）", () => {
  afterEach(unmountAll);

  it("改用上下方向键：上减下加，左右方向键忽略", async () => {
    const pane = mountPane({
      splitSet: { ...SPLIT_SET, split: "horizontal" }
    });
    expect(pane.separator.getAttribute("aria-orientation")).toBe("horizontal");

    pressKey(pane.separator, { key: "ArrowUp" });
    await settle();
    expectNotified(pane, 59);

    pressKey(pane.separator, { key: "ArrowDown" });
    await settle();
    expect(pane.events("update:percent")).toEqual([[59], [60]]);

    const left = pressKey(pane.separator, { key: "ArrowLeft" });
    await settle();
    expect(left.defaultPrevented).toBe(false);
    expect(pane.events("update:percent")).toEqual([[59], [60]]);
  });

  it("重置按钮只作视觉提示：对辅助技术隐藏，悬停文案说明用途", () => {
    const pane = mountPane();

    expect(pane.resetButton.getAttribute("aria-hidden")).toBe("true");
    expect(pane.resetButton.getAttribute("title")).toBe("重置分栏");
  });
});
