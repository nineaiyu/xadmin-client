import {
  readStoredPrefs,
  resetTableBarMocks,
  tableBarEnv
} from "./tableBarMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  changeLabels,
  dragEnd,
  mountTableBar,
  panelValues,
  unmountTableBars
} from "./tableBarHarness";

afterEach(() => {
  unmountTableBars();
  resetTableBarMocks();
});

describe("RePureTableBar 列设置面板：拖拽排序", () => {
  it("拖拽实例：手柄 .drag-btn、动画 300ms，目标为勾选组的首个子元素（ref 名随 tableKey）", async () => {
    const bar = await mountTableBar({ props: { tableKey: "demo" } });
    const { sortable } = tableBarEnv();

    expect(sortable.options).toHaveLength(1);
    expect(sortable.options[0]).toMatchObject({
      animation: 300,
      handle: ".drag-btn"
    });
    const group = bar.wrapper.find(".el-checkbox-group").element;
    expect(sortable.targets[0]()).toBe(group.firstElementChild);
  });

  it("悬停 / 按下 / 触摸拖拽手柄：先销毁再重建拖拽实例", async () => {
    const bar = await mountTableBar();
    const { sortable } = tableBarEnv();
    const handle = bar.dragHandle(0);

    await handle.trigger("mouseenter");
    expect(sortable.destroy).toHaveBeenCalledTimes(1);
    expect(sortable.init).toHaveBeenCalledTimes(1);

    await handle.trigger("mousedown");
    await handle.trigger("touchstart");
    expect(sortable.destroy).toHaveBeenCalledTimes(3);
    expect(sortable.init).toHaveBeenCalledTimes(3);
  });

  it("非固定列之间拖拽：按目标下标重排列序并持久化；面板行序不变", async () => {
    const bar = await mountTableBar();

    const downward = dragEnd(0, 2);
    expect(changeLabels(bar.lastChange())).toEqual(["状态", "备注", "名称"]);
    expect(readStoredPrefs()["/system/user"].order).toEqual([
      "状态",
      "备注",
      "名称"
    ]);
    // DOM 位移保留（组件不介入），面板行序仍是元数据顺序
    expect(downward.order()).toEqual(["1", "2", "0"]);
    expect(panelValues(bar)).toEqual(["名称", "状态", "备注"]);

    const upward = dragEnd(2, 0);
    expect(changeLabels(bar.lastChange())).toEqual(["名称", "状态", "备注"]);
    expect(upward.order()).toEqual(["2", "0", "1"]);
  });

  it("涉及固定列（拖固定列本身、或把别的列拖到固定列位置）：列序不变、不写持久化，并撤销 DOM 位移", async () => {
    const bar = await mountTableBar();
    await bar.pinIcons(0)[0].trigger("click");
    const before = changeLabels(bar.lastChange());

    expect(dragEnd(0, 2).order()).toEqual(["0", "1", "2"]);
    expect(dragEnd(2, 0).order()).toEqual(["0", "1", "2"]);
    expect(dragEnd(1, 0).order()).toEqual(["0", "1", "2"]);

    expect(changeLabels(bar.lastChange())).toEqual(before);
    expect(readStoredPrefs()).toEqual({});
  });

  it("固定列不在拖拽路径上时不受影响", async () => {
    const bar = await mountTableBar();
    await bar.pinIcons(0)[0].trigger("click");

    const drag = dragEnd(1, 2);
    expect(drag.order()).toEqual(["0", "2", "1"]);
    expect(changeLabels(bar.lastChange())).toEqual(["名称", "备注", "状态"]);
  });

  it("下标缺失时不做任何处理", async () => {
    const bar = await mountTableBar();
    const onEnd = tableBarEnv().sortable.options[0].onEnd;
    expect(onEnd).toBeDefined();
    const before = bar.changes().length;

    onEnd?.({
      oldIndex: undefined,
      newIndex: 1,
      evt: { item: document.createElement("div") }
    });
    expect(bar.changes()).toHaveLength(before);
    expect(readStoredPrefs()).toEqual({});
  });
});

describe("RePureTableBar 弹层触发器的键盘可达性", () => {
  it("列设置 / 密度入口：Enter 与 Space 派发 click 交给触发器，其它按键不响应", async () => {
    const bar = await mountTableBar();

    for (const label of ["列设置", "密度"]) {
      const entry = bar.byLabel(label);
      const dispatch = vi.spyOn(entry.element, "dispatchEvent");
      const clicks = () =>
        dispatch.mock.calls.filter(([event]) => event.type === "click");

      await entry.trigger("keydown", { key: "a" });
      expect(clicks()).toHaveLength(0);

      await entry.trigger("keydown", { key: "Enter" });
      await entry.trigger("keydown", { key: " " });
      expect(clicks()).toHaveLength(2);
      expect(clicks().every(([event]) => event.cancelable)).toBe(true);

      dispatch.mockRestore();
    }
  });
});
