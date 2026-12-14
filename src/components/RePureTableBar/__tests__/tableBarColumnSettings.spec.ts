import {
  ROUTE_PATH,
  readStoredPrefs,
  resetTableBarMocks,
  seedPrefs,
  tableBarEnv
} from "./tableBarMocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PIN_LEFT,
  PIN_RIGHT,
  UNPIN,
  changeHidden,
  changeLabels,
  defaultColumns,
  fixedOf,
  mountTableBar,
  panelChecked,
  panelValues,
  unmountTableBars
} from "./tableBarHarness";
import { SAVE_DEBOUNCE_MS } from "../src/tablePrefsStorage";

afterEach(() => {
  unmountTableBars();
  resetTableBarMocks();
});

describe("RePureTableBar 列设置面板：初始渲染", () => {
  it("弹层契约：点击触发、底部左对齐、宽 245、无内边距；入口可聚焦且可访问名为「列设置」", async () => {
    const bar = await mountTableBar();
    const popover = bar.wrapper.find(".stub-popover");
    expect(popover.attributes("data-trigger")).toBe("click");
    expect(popover.attributes("data-placement")).toBe("bottom-start");
    expect(popover.attributes("data-width")).toBe("245");
    expect(popover.attributes("data-popper-style")).toBe('{"padding":0}');

    const entry = bar.byLabel("列设置");
    expect(entry.attributes("role")).toBe("button");
    expect(entry.attributes("tabindex")).toBe("0");
    expect(entry.attributes("data-tippy")).toBe("列设置");
  });

  it("含「列展示」全选框与「重置」按钮；每列一行，全部可见时全选框为选中且非半选", async () => {
    const bar = await mountTableBar();

    expect(
      bar.wrapper.find(".stub-popover__content .el-checkbox__label").text()
    ).toBe("列展示");
    expect(bar.resetButton().text()).toBe("重置");
    expect(bar.columnRows()).toHaveLength(3);
    expect(panelValues(bar)).toEqual(["名称", "状态", "备注"]);
    expect(panelChecked(bar)).toEqual([true, true, true]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(true);
    expect(all.element.indeterminate).toBe(false);
  });

  it("每行依次为拖拽手柄、勾选框、左 / 右固定图标；缺省可拖、未固定", async () => {
    const bar = await mountTableBar();
    const [row] = bar.columnRows();

    expect(row.find(".drag-btn").classes()).toContain("cursor-grab!");
    expect(row.find(".el-checkbox__label").text()).toBe("名称");
    expect(bar.pinIcons(0).map(pin => pin.attributes("aria-label"))).toEqual([
      PIN_LEFT,
      PIN_RIGHT
    ]);
    expect(bar.pinIcons(0).map(pin => pin.attributes("data-tippy"))).toEqual([
      PIN_LEFT,
      PIN_RIGHT
    ]);
    expect(
      bar.pinIcons(0).every(pin => !pin.classes().includes("text-primary"))
    ).toBe(true);
  });

  it("布尔 hide 的默认隐藏列不进勾选清单；函数式 hide 的列判定不到，仍显示为已勾选", async () => {
    const bar = await mountTableBar({
      columns: [
        { label: "名称" },
        { label: "密码", hide: true },
        { label: "盐值", hide: () => true },
        { label: "状态" }
      ]
    });

    expect(panelValues(bar)).toEqual(["名称", "密码", "盐值", "状态"]);
    expect(panelChecked(bar)).toEqual([true, false, true, true]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(false);
    expect(all.element.indeterminate).toBe(true);
    // 首帧 change：函数式 hide 原样保留（不被改写成布尔）
    expect(changeHidden(bar.lastChange())).toEqual([false, true, false, false]);
  });
});

describe("RePureTableBar 列设置面板：单列显隐", () => {
  it("取消勾选：该列隐藏、经 change 与表格插槽通知、本地即存；全选框转半选", async () => {
    const bar = await mountTableBar();

    await bar.columnCheckbox("状态").trigger("click");
    expect(changeHidden(bar.lastChange())).toEqual([false, true, false]);
    expect(
      bar.tableScopes.at(-1)?.dynamicColumns.map(column => column.hide === true)
    ).toEqual([false, true, false]);
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({
      size: "default",
      hidden: ["状态"],
      order: ["名称", "状态", "备注"]
    });

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(false);
    expect(all.element.indeterminate).toBe(true);
    expect(bar.columnCheckbox("状态").element.checked).toBe(false);
  });

  it("重新勾选恢复显示，偏好里的隐藏清单随之移除，全选框回到选中", async () => {
    seedPrefs({ hidden: ["状态"] });
    const bar = await mountTableBar();

    await bar.columnCheckbox("状态").trigger("click");
    expect(changeHidden(bar.lastChange())).toEqual([false, false, false]);
    expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual([]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(true);
    expect(all.element.indeterminate).toBe(false);
  });

  it("逐列取消到最后一列：全选框为未选且非半选，隐藏清单为全部列", async () => {
    const bar = await mountTableBar();

    for (const label of ["名称", "状态", "备注"]) {
      await bar.columnCheckbox(label).trigger("click");
    }
    expect(panelChecked(bar)).toEqual([false, false, false]);
    expect(changeHidden(bar.lastChange())).toEqual([true, true, true]);
    expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual([
      "名称",
      "状态",
      "备注"
    ]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(false);
    expect(all.element.indeterminate).toBe(false);
  });
});

describe("RePureTableBar 列设置面板：全选", () => {
  it("点击全选框取消全部：所有列隐藏、已勾选清空、半选态清除", async () => {
    const bar = await mountTableBar();

    await bar.checkboxInputs()[0].trigger("click");
    expect(changeHidden(bar.lastChange())).toEqual([true, true, true]);
    expect(panelChecked(bar)).toEqual([false, false, false]);
    expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual([
      "名称",
      "状态",
      "备注"
    ]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(false);
    expect(all.element.indeterminate).toBe(false);
  });

  it("半选态下点击全选框：全部列恢复显示，隐藏清单清空", async () => {
    seedPrefs({ hidden: ["状态", "备注"] });
    const bar = await mountTableBar();

    await bar.checkboxInputs()[0].trigger("click");
    expect(changeHidden(bar.lastChange())).toEqual([false, false, false]);
    expect(panelChecked(bar)).toEqual([true, true, true]);
    expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual([]);

    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(true);
    expect(all.element.indeterminate).toBe(false);
  });
});

describe("RePureTableBar 列设置面板：固定列", () => {
  it("左固定：fixed=left、左图标高亮并改为「取消固定」、手柄变不可拖拽", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(0)[0].trigger("click");
    expect(fixedOf(bar.lastChange())).toEqual(["left", undefined, undefined]);

    const [left, right] = bar.pinIcons(0);
    expect(left.classes()).toContain("text-primary");
    expect(left.attributes("aria-label")).toBe(UNPIN);
    expect(left.attributes("data-tippy")).toBe(UNPIN);
    expect(right.classes()).not.toContain("text-primary");
    expect(right.attributes("aria-label")).toBe(PIN_RIGHT);
    expect(bar.dragHandle(0).classes()).toContain("cursor-no-drop!");
    expect(bar.dragHandle(1).classes()).toContain("cursor-grab!");
  });

  it("再次点击左固定图标取消固定", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(0)[0].trigger("click");
    await bar.pinIcons(0)[0].trigger("click");
    expect(fixedOf(bar.lastChange())).toEqual([false, undefined, undefined]);
    expect(bar.pinIcons(0)[0].attributes("aria-label")).toBe(PIN_LEFT);
    expect(bar.dragHandle(0).classes()).toContain("cursor-grab!");
  });

  it("右固定：fixed=right、右图标高亮并改为「取消固定」", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(2)[1].trigger("click");
    expect(fixedOf(bar.lastChange())).toEqual([undefined, undefined, "right"]);

    const [left, right] = bar.pinIcons(2);
    expect(right.classes()).toContain("text-primary");
    expect(right.attributes("aria-label")).toBe(UNPIN);
    expect(left.attributes("aria-label")).toBe(PIN_LEFT);
  });

  it("左右互斥：已左固定时点右固定切到右侧，再点左固定切回左侧", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(0)[0].trigger("click");
    await bar.pinIcons(0)[1].trigger("click");
    expect(bar.lastChange()?.dynamicColumns[0].fixed).toBe("right");
    expect(bar.pinIcons(0)[0].attributes("aria-label")).toBe(PIN_LEFT);

    await bar.pinIcons(0)[0].trigger("click");
    expect(bar.lastChange()?.dynamicColumns[0].fixed).toBe("left");
    expect(bar.pinIcons(0)[1].attributes("aria-label")).toBe(PIN_RIGHT);
  });

  it("固定不写入偏好：既不落本地也不发远端（偏好只含密度 / 显隐 / 列序）", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(0)[0].trigger("click");
    expect(readStoredPrefs()).toEqual({});
    expect(tableBarEnv().setSiteConfig).not.toHaveBeenCalled();
  });

  it("键盘 Enter / Space 与点击同路径", async () => {
    const bar = await mountTableBar();

    await bar.pinIcons(0)[0].trigger("keydown", { key: "Enter" });
    expect(bar.lastChange()?.dynamicColumns[0].fixed).toBe("left");
    await bar.pinIcons(0)[0].trigger("keydown", { key: " " });
    expect(bar.lastChange()?.dynamicColumns[0].fixed).toBe(false);
  });
});

describe("RePureTableBar 列设置面板：重置", () => {
  it("清空已存偏好并补发一次远端清除：显隐 / 固定 / 勾选态回到 props 默认", async () => {
    vi.useFakeTimers();
    try {
      const bar = await mountTableBar();

      // 先制造定制态：左固定「名称」、取消勾选「状态」（后者即时落本地偏好）
      await bar.pinIcons(0)[0].trigger("click");
      await bar.columnCheckbox("状态").trigger("click");
      expect(readStoredPrefs()[ROUTE_PATH].hidden).toEqual(["状态"]);

      await bar.resetButton().trigger("click");

      expect(changeHidden(bar.lastChange())).toEqual([false, false, false]);
      expect(fixedOf(bar.lastChange())).toEqual([
        undefined,
        undefined,
        undefined
      ]);
      expect(bar.pinIcons(0)[0].attributes("aria-label")).toBe(PIN_LEFT);
      expect(panelChecked(bar)).toEqual([true, true, true]);

      // 持久化偏好被清空：本地写入空偏好，远端防抖后下发清除
      expect(readStoredPrefs()[ROUTE_PATH]).toEqual({});
      await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);
      expect(tableBarEnv().setSiteConfig).toHaveBeenCalledTimes(1);
      expect(tableBarEnv().setSiteConfig).toHaveBeenCalledWith({
        TablePrefs: { [ROUTE_PATH]: {} }
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it("已存偏好里被隐藏的列恢复显示，隐藏清单清空", async () => {
    seedPrefs({ hidden: ["状态"] });
    const bar = await mountTableBar();
    expect(bar.columnCheckbox("状态").element.checked).toBe(false);

    await bar.resetButton().trigger("click");

    expect(changeHidden(bar.lastChange())).toEqual([false, false, false]);
    expect(bar.columnCheckbox("状态").element.checked).toBe(true);
    const all = bar.checkboxInputs()[0];
    expect(all.element.checked).toBe(true);
    expect(all.element.indeterminate).toBe(false);
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({});
  });

  it("已存列序在重置后失效：列序回到 props 默认，面板行序仍为元数据顺序", async () => {
    seedPrefs({ order: ["备注", "名称", "状态"] });
    const bar = await mountTableBar();
    expect(changeLabels(bar.lastChange())).toEqual(["备注", "名称", "状态"]);

    await bar.resetButton().trigger("click");

    expect(changeLabels(bar.lastChange())).toEqual(["名称", "状态", "备注"]);
    expect(panelValues(bar)).toEqual(["名称", "状态", "备注"]);
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({});
  });

  it("切过密度再重置：密度回落默认，无 label 的选择列仍在队首，默认态不写回偏好", async () => {
    const bar = await mountTableBar({
      columns: [{ type: "selection", fixed: "left" }, ...defaultColumns()]
    });

    // 切密度会立即保存偏好（含列序，无 label 的列不入序）
    await bar.densityItems()[0].trigger("click");
    expect(bar.lastChange()?.size).toBe("large");
    expect(readStoredPrefs()[ROUTE_PATH].size).toBe("large");

    await bar.resetButton().trigger("click");

    expect(bar.lastChange()?.size).toBe("default");
    expect(bar.tableScopes.at(-1)?.size).toBe("default");
    expect(
      bar.lastChange()?.dynamicColumns.map(col => col.label ?? col.type)
    ).toEqual(["selection", "名称", "状态", "备注"]);
    expect(readStoredPrefs()[ROUTE_PATH]).toEqual({});
  });
});
