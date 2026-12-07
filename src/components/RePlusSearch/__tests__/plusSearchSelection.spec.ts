import { describe, expect, it } from "vitest";

import {
  createPagination,
  formatValue,
  mergeSelection,
  selectedPkOf,
  selectedPks,
  type SelectionRow
} from "../src/selection";

/** 实体搜索选中逻辑（纯函数）守护；接到响应式状态上的行为见 plusSearchBehavior.spec.ts */

const row = (pk: number): SelectionRow => ({ pk, name: `名称${pk}` });

/** 已选项（el-select 的值形态） */
const picked = (pk: number) => ({ pk, label: `名称${pk}` });

const NAME = "name";
const PK = "pk";

/** 以缺省字段做一次勾选合并 */
const merge = (
  val: SelectionRow[],
  dataList: SelectionRow[],
  selected: SelectionRow[]
) => mergeSelection({ val, dataList, selected, labelKey: NAME, valueKey: PK });

describe("实体搜索取值", () => {
  it("字符串键读行上的属性；函数键按行求值", () => {
    const item = { ...row(1), code: "A-001" };
    expect(formatValue(item, "name")).toBe("名称1");
    expect(formatValue(item, "code")).toBe("A-001");
    expect(formatValue(item, (target: SelectionRow) => `${target.pk}号`)).toBe(
      "1号"
    );
  });

  it("行上没有该字段时取不到值", () => {
    expect(formatValue(row(1), "title")).toBeUndefined();
  });

  it("已选项的主键集合：字段随 valueKey", () => {
    expect(selectedPks([picked(1), picked(2)], PK)).toEqual([1, 2]);
    expect(selectedPks([{ id: 7, label: "甲" }], "id")).toEqual([7]);
  });

  it("v-model 非数组（单选对象 / 空值 / 字符串）时没有可合并的集合", () => {
    expect(selectedPks(picked(1), PK)).toEqual([]);
    expect(selectedPks(undefined, PK)).toEqual([]);
    expect(selectedPks(null, PK)).toEqual([]);
    expect(selectedPks("关键字", PK)).toEqual([]);
  });

  it("单选高亮只认带 pk 的对象：数组、空值与不含 pk 的对象都不高亮", () => {
    expect(selectedPkOf(picked(2))).toBe(2);
    expect(selectedPkOf([picked(2)])).toBeUndefined();
    expect(selectedPkOf(undefined)).toBeUndefined();
    expect(selectedPkOf({ label: "无主键" })).toBeUndefined();
  });
});

describe("实体搜索勾选合并", () => {
  it("追加本轮新勾选的行，已选项原样保留", () => {
    expect(merge([row(1), row(2)], [row(1), row(2)], [picked(1)])).toEqual([
      picked(1),
      picked(2)
    ]);
  });

  it("当前页里「已选但本轮未勾选」的行被移除；不在当前页的已选项不动", () => {
    expect(
      merge(
        [row(3)],
        [row(1), row(2), row(3)],
        [picked(1), picked(2), picked(9)]
      )
    ).toEqual([picked(9), picked(3)]);
  });

  it("全部取消勾选时只留下其它页的选中项", () => {
    expect(merge([], [row(1), row(2)], [picked(1), picked(9)])).toEqual([
      picked(9)
    ]);
  });

  it("没有增删时返回原数组（同一引用）", () => {
    const selected = [picked(1), picked(9)];
    expect(merge([row(1)], [row(1)], selected)).toBe(selected);
  });

  it("本轮勾选里的重复行只追加一次", () => {
    expect(merge([row(2), row(2)], [row(2)], [])).toEqual([picked(2)]);
  });

  it("label 按函数字段取值", () => {
    const merged = mergeSelection({
      val: [row(2)],
      dataList: [row(2)],
      selected: [],
      labelKey: (item: SelectionRow) => `${item.name}（${item.pk}）`,
      valueKey: PK
    });
    expect(merged).toEqual([{ pk: 2, label: "名称2（2）" }]);
  });
});

describe("实体搜索分页缺省", () => {
  it("普通列表：每页 10 条、带翻页器", () => {
    expect(createPagination({}, false)).toEqual({
      total: 0,
      pageSize: 10,
      currentPage: 1,
      pageSizes: [10],
      layout: "prev, pager, next, jumper, total",
      size: "small",
      background: true
    });
  });

  it("树形列表：一次性铺开（每页 1000 条、只显示总数）", () => {
    expect(createPagination(undefined, true)).toMatchObject({
      pageSize: 1000,
      pageSizes: [1000],
      layout: "total"
    });
  });

  it("调用侧的分页配置逐项覆盖缺省值", () => {
    expect(
      createPagination({ pageSize: 50, pageSizes: [50, 100] }, false)
    ).toMatchObject({
      pageSize: 50,
      pageSizes: [50, 100],
      layout: "prev, pager, next, jumper, total"
    });
  });
});
