import { afterEach, describe, expect, it } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

import {
  BOX,
  SPLIT_SET,
  mountPane,
  mouse,
  unmountAll,
  type PaneFixture
} from "./splitPaneHarness";
import { isPastThreshold, pageOffset, pointerPercent } from "../geometry";

/** 分隔条上的按下点 */
const START = { x: 500, y: 10 };

/** 在分隔条（缺省）或中央重置按钮上按下鼠标 */
const press = (
  pane: PaneFixture,
  target: "separator" | "button" = "separator",
  button = 0
) => {
  const element = target === "button" ? pane.resetButton : pane.separator;
  element.dispatchEvent(
    mouse("mousedown", START, { button, buttons: button === 0 ? 1 : 2 })
  );
};

/** 按住左键在容器内移动；buttons=0 表示按键已松开 */
const move = (pane: PaneFixture, x: number, buttons = 1) => {
  pane.container.dispatchEvent(
    mouse("mousemove", { x, y: START.y }, { buttons })
  );
};

/** 在窗口任意位置松手（mouseup 兜底挂在 window 上） */
const release = () => window.dispatchEvent(new MouseEvent("mouseup"));

/** body 是否处于「拖拽中」的全局禁选态 */
const bodyLocked = () => document.body.classList.contains("splitter-dragging");

describe("ReSplitPane 指针拖拽（左右分栏）", () => {
  afterEach(unmountAll);

  it("按下即显示遮罩并锁定选区，松手后还原（不等位移阈值）", async () => {
    const pane = mountPane();
    expect(pane.maskVisible()).toBe(false);

    press(pane);
    await nextTick();
    expect(pane.maskVisible()).toBe(true);
    expect(bodyLocked()).toBe(true);
    // 仅按下不切换光标：是否拖拽留待位移判定
    expect(pane.container.style.cursor).toBe("default");

    release();
    await nextTick();
    expect(pane.maskVisible()).toBe(false);
    expect(bodyLocked()).toBe(false);
  });

  it("点击分隔条（位移未超阈值）不产生任何事件", async () => {
    const pane = mountPane();

    press(pane);
    move(pane, START.x + 1);
    release();
    await flushPromises();

    expect(pane.events("update:percent")).toEqual([]);
    expect(pane.events("resize")).toEqual([]);
    expect(pane.events("drag-end")).toEqual([]);
    expect(pane.events("reset")).toEqual([]);
  });

  it("拖拽按容器几何换算比例并实时通知，期间光标切为横向调整", async () => {
    const pane = mountPane();
    pane.layout(BOX);

    press(pane);
    move(pane, 600);
    await flushPromises();
    // (600 − 100) / 1000：页坐标减去容器偏移，按容器宽度归一
    expect(pane.events("update:percent")).toEqual([[50]]);
    expect(pane.events("resize")).toEqual([[50]]);
    expect(pane.container.style.cursor).toBe("col-resize");
    expect(pane.events("drag-end")).toEqual([]);

    move(pane, 700);
    await flushPromises();
    expect(pane.events("update:percent")).toEqual([[50], [60]]);

    release();
    await flushPromises();
    expect(pane.events("drag-end")).toEqual([[60]]);
    expect(pane.container.style.cursor).toBe("default");
  });

  it("拖进两侧最小宽度以内不更新，回到边界内继续更新", async () => {
    const pane = mountPane();
    pane.layout(BOX);

    press(pane);
    move(pane, 105);
    await flushPromises();
    // 已进入拖拽态（光标切换），但 0.5% 越过左栏最小宽度
    expect(pane.container.style.cursor).toBe("col-resize");
    // 恰好 90% 同样不许：两侧边界都是开区间
    move(pane, 1000);
    await flushPromises();
    expect(pane.events("update:percent")).toEqual([]);

    move(pane, 999);
    await flushPromises();
    expect(pane.events("update:percent")).toEqual([[89.9]]);
  });

  it("drag-end 带出的是当前受控比例，而不是刚拖出的值", async () => {
    // 父组件不接 update:percent：受控值停在初始值，drag-end 也随它
    const pane = mountPane({ controlled: false });
    pane.layout(BOX);

    press(pane);
    move(pane, 600);
    await flushPromises();
    release();
    await flushPromises();

    expect(pane.events("update:percent")).toEqual([[50]]);
    expect(pane.events("drag-end")).toEqual([[60]]);
  });

  it("非左键按下不进入拖拽", async () => {
    const pane = mountPane();
    pane.layout(BOX);

    press(pane, "separator", 2);
    await nextTick();
    expect(pane.maskVisible()).toBe(false);
    expect(bodyLocked()).toBe(false);

    move(pane, 600);
    await flushPromises();
    expect(pane.events("update:percent")).toEqual([]);
  });

  it("点击中央重置按钮恢复默认比例", async () => {
    const pane = mountPane();

    press(pane, "button");
    release();
    await flushPromises();

    expect(pane.events("update:percent")).toEqual([[40]]);
    expect(pane.events("resize")).toEqual([[40]]);
    expect(pane.events("reset")).toEqual([[40]]);
    expect(pane.events("drag-end")).toEqual([[40]]);
  });

  it("从中央按钮起拖按拖拽处理，不触发重置", async () => {
    const pane = mountPane();
    pane.layout(BOX);

    press(pane, "button");
    move(pane, 600);
    await flushPromises();
    release();
    await flushPromises();

    expect(pane.events("update:percent")).toEqual([[50]]);
    expect(pane.events("drag-end")).toEqual([[50]]);
    expect(pane.events("reset")).toEqual([]);
  });

  it("容器外松手后按键已松开的指针回到容器，按拖拽结束收尾", async () => {
    const pane = mountPane();
    pane.layout(BOX);

    press(pane);
    move(pane, 600);
    await flushPromises();
    // 切走窗口等场景收不到 mouseup：按键已松开（buttons=0）的 mousemove 即视为松手
    move(pane, 650, 0);
    await flushPromises();
    expect(pane.events("drag-end")).toEqual([[50]]);
    expect(bodyLocked()).toBe(false);
    expect(pane.container.style.cursor).toBe("default");

    // 迟到的 mouseup 不重复收尾
    release();
    await flushPromises();
    expect(pane.events("drag-end")).toEqual([[50]]);
  });

  it("拖拽途中卸载会解除选区锁", async () => {
    const pane = mountPane();

    press(pane);
    await nextTick();
    expect(bodyLocked()).toBe(true);

    pane.unmount();
    expect(bodyLocked()).toBe(false);
  });
});

describe("ReSplitPane 指针拖拽（上下分栏）", () => {
  afterEach(unmountAll);

  /** 上下分栏：高 800，上边缘在页面 y=50 */
  const mountHorizontal = () => {
    const pane = mountPane({
      splitSet: { ...SPLIT_SET, split: "horizontal" }
    });
    pane.layout({ width: 1000, height: 800, left: 0, top: 50 });
    return pane;
  };

  it("按纵向几何换算比例，光标为纵向调整", async () => {
    const pane = mountHorizontal();
    pane.separator.dispatchEvent(
      mouse("mousedown", { x: 10, y: 300 }, { button: 0, buttons: 1 })
    );
    pane.container.dispatchEvent(
      mouse("mousemove", { x: 10, y: 400 }, { buttons: 1 })
    );
    await flushPromises();

    // (400 − 50) / 800
    expect(pane.events("update:percent")).toEqual([[43.75]]);
    expect(pane.container.style.cursor).toBe("row-resize");
  });

  it("横向位移越过阈值同样进入拖拽态，比例跟随指针的纵向位置", async () => {
    const pane = mountHorizontal();
    // 按下点取当前比例对应的纵向位置：50 + 800 × 60%
    pane.separator.dispatchEvent(
      mouse("mousedown", { x: 10, y: 530 }, { button: 0, buttons: 1 })
    );
    // 位移阈值是二维判定的：纯横向移动也算拖拽
    pane.container.dispatchEvent(
      mouse("mousemove", { x: 600, y: 530 }, { buttons: 1 })
    );
    await flushPromises();

    expect(pane.container.style.cursor).toBe("row-resize");
    expect(pane.events("update:percent")).toEqual([[60]]);
  });
});

describe("ReSplitPane 偏移换算", () => {
  afterEach(unmountAll);

  it("容器偏移沿 offsetParent 链累加（与页坐标同一坐标系）", async () => {
    const pane = mountPane();
    pane.layout({ ...BOX, parentLeft: 40 });

    press(pane);
    // 容器自身偏移 100 + 定位父级偏移 40
    move(pane, 640);
    await flushPromises();

    expect(pane.events("update:percent")).toEqual([[50]]);
  });

  it("受控比例落在左栏的内联宽度上", async () => {
    const wrapper: VueWrapper = mountPane().wrapper;
    const left = wrapper.find(".splitter-paneL");

    expect(left.attributes("style")).toContain("width: 60%");
    expect(left.classes()).toContain("vertical");
    expect(wrapper.find(".splitter-paneR").text()).toBe("右");
  });
});

describe("ReSplitPane 拖拽几何（纯函数）", () => {
  /** 带指定偏移的元素；parent 非空时作为其定位父级 */
  const element = (
    offset: { left?: number; top?: number },
    parent: HTMLElement | null = null
  ) => {
    const el = document.createElement("div");
    const define = (name: string, value: unknown) =>
      Object.defineProperty(el, name, { configurable: true, value });
    define("offsetLeft", offset.left ?? 0);
    define("offsetTop", offset.top ?? 0);
    define("offsetParent", parent);
    return el;
  };

  it("位移阈值 2px：任一方向达到即算拖拽", () => {
    expect(isPastThreshold(100, 100, 100, 100)).toBe(false);
    // 两个方向各差 1px 仍算点击
    expect(isPastThreshold(101, 99, 100, 100)).toBe(false);
    expect(isPastThreshold(102, 100, 100, 100)).toBe(true);
    expect(isPastThreshold(100, 98, 100, 100)).toBe(true);
  });

  it("pageOffset 沿 offsetParent 链累加，按分栏方向取轴", () => {
    const el = element({ left: 100, top: 50 }, element({ left: 40, top: 7 }));

    expect(pageOffset(el, true)).toBe(140);
    expect(pageOffset(el, false)).toBe(57);
  });

  it("pointerPercent 越界或容器尺寸为 0 时返回 null", () => {
    const container = element({ left: 100 });
    Object.defineProperty(container, "offsetWidth", {
      configurable: true,
      value: 1000
    });

    expect(pointerPercent(container, 600, true, 10)).toBe(50);
    expect(pointerPercent(container, 105, true, 10)).toBeNull();
    expect(pointerPercent(container, 1000, true, 10)).toBeNull();
    // 上下分栏按高度换算：未补高度的容器尺寸为 0
    expect(pointerPercent(container, 600, false, 10)).toBeNull();
  });
});
