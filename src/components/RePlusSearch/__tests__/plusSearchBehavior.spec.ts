import { ref } from "vue";
import type { RecordType } from "plus-pro-components";
import { afterEach, describe, expect, it } from "vitest";

import {
  mountPlusSearch,
  unmountAll,
  type SearchRow
} from "./plusSearchHarness";

/** 一行候选数据：label 取 name */
const row = (pk: number): SearchRow => ({ pk, name: `名称${pk}` });

/** 已选项（el-select 的值形态：{ pk, label }） */
const picked = (pk: number) => ({ pk, label: `名称${pk}` });

describe("usePlusSearch 分页配置", () => {
  afterEach(unmountAll);

  it("普通列表：每页 10 条、带翻页器", () => {
    const { hook } = mountPlusSearch();
    expect(hook.defaultPagination).toMatchObject({
      total: 0,
      currentPage: 1,
      pageSize: 10,
      pageSizes: [10],
      layout: "prev, pager, next, jumper, total",
      size: "small",
      background: true
    });
  });

  it("树形列表：一次性铺开（每页 1000 条、只显示总数）", () => {
    const { hook } = mountPlusSearch({ isTree: true });
    expect(hook.defaultPagination).toMatchObject({
      pageSize: 1000,
      pageSizes: [1000],
      layout: "total"
    });
  });

  it("调用侧的分页配置覆盖缺省值", () => {
    const { hook } = mountPlusSearch({
      pagination: {
        pageSize: 50,
        pageSizes: [50, 100],
        layout: "total, prev, pager, next"
      }
    });
    expect(hook.defaultPagination).toMatchObject({
      pageSize: 50,
      pageSizes: [50, 100],
      layout: "total, prev, pager, next",
      background: true
    });
  });
});

describe("usePlusSearch 多选合并", () => {
  afterEach(unmountAll);

  it("勾选新行：追加 { pk, label }（label 取 valueProps.label 字段）并换新数组引用", async () => {
    const pane = mountPlusSearch({ modelValue: [picked(1)] });
    const original = pane.selectValue.value;

    await pane.select([row(1), row(2)]);

    expect(pane.selectValue.value).toEqual([picked(1), picked(2)]);
    expect(pane.selectValue.value).not.toBe(original);
  });

  it("取消勾选：移除「当前页已选且不在本轮勾选里」的行，其它页的选中项保留", async () => {
    const pane = mountPlusSearch({
      modelValue: [picked(1), picked(2), { pk: 9, label: "其它页" }]
    });
    await pane.loadRows([row(1), row(2), row(3)]);

    await pane.select([row(3)]);

    expect(pane.selectValue.value).toEqual([
      { pk: 9, label: "其它页" },
      picked(3)
    ]);
  });

  it("没有增删时保持原数组引用（不产生无谓的 v-model 写入）", async () => {
    const pane = mountPlusSearch({ modelValue: [picked(1)] });
    const original = pane.selectValue.value;
    await pane.loadRows([row(1)]);

    await pane.select([row(1)]);

    expect(pane.selectValue.value).toBe(original);
  });

  it("单选形态（v-model 非数组）不参与合并", async () => {
    const pane = mountPlusSearch({
      modelValue: picked(1),
      multiple: false
    });

    await pane.select([row(2)]);

    expect(pane.selectValue.value).toEqual(picked(1));
  });

  it("label 取值支持函数：按行求值", async () => {
    const pane = mountPlusSearch({
      valueProps: {
        value: "pk",
        label: (item: RecordType) => `${item.name}·后缀`
      }
    });

    await pane.select([row(2)]);

    expect(pane.selectValue.value).toEqual([{ pk: 2, label: "名称2·后缀" }]);
  });

  it("label 取值为响应式引用：取其当前值作字段名", async () => {
    const label = ref("name");
    const pane = mountPlusSearch({ valueProps: { value: "pk", label } });
    const both = { pk: 3, name: "名称3", title: "标题3" };

    await pane.select([row(2)]);
    label.value = "title";
    await pane.select([both]);

    expect(pane.selectValue.value).toEqual([
      picked(2),
      { pk: 3, label: "标题3" }
    ]);
  });
});

describe("usePlusSearch 取数完成与清除", () => {
  afterEach(unmountAll);

  it("取数完成：记下当前页行数据，并把已选中的行回显为勾选", async () => {
    const pane = mountPlusSearch({ modelValue: [picked(2)] });

    await pane.loadRows([row(1), row(2), row(3)]);

    expect(pane.table.toggleRowSelection).toHaveBeenCalledTimes(1);
    expect(pane.table.toggleRowSelection).toHaveBeenCalledWith(row(2), true);
  });

  it("取数没有结果时行数据为空", async () => {
    const pane = mountPlusSearch({ modelValue: [picked(2)] });

    await pane.loadRows([]);

    expect(pane.table.toggleRowSelection).not.toHaveBeenCalled();
  });

  it("单选形态取数完成后不回显勾选", async () => {
    const pane = mountPlusSearch({ modelValue: picked(2), multiple: false });

    await pane.loadRows([row(2)]);

    expect(pane.table.toggleRowSelection).not.toHaveBeenCalled();
  });

  it("清除：清空列表勾选，多选回到空数组", () => {
    const pane = mountPlusSearch({ modelValue: [picked(1)] });

    pane.hook.onClear();

    expect(pane.table.clearSelection).toHaveBeenCalledTimes(1);
    expect(pane.selectValue.value).toEqual([]);
  });

  it("清除（单选）：v-model 回到 undefined", () => {
    const pane = mountPlusSearch({ modelValue: picked(1), multiple: false });

    pane.hook.onClear();

    expect(pane.selectValue.value).toBeUndefined();
  });

  it("移除标签：把列表里对应的那一行取消勾选", async () => {
    const pane = mountPlusSearch({ modelValue: [picked(2)] });
    await pane.loadRows([row(1), row(2)]);

    pane.hook.removeTag(picked(2));

    expect(pane.table.toggleRowSelection).toHaveBeenCalledWith(row(2), false);
  });

  it("列表还没有数据时移除标签：不做任何事也不报错", () => {
    const pane = mountPlusSearch();

    expect(() => pane.hook.removeTag(picked(2))).not.toThrow();
    expect(pane.table.toggleRowSelection).not.toHaveBeenCalled();
  });
});

describe("usePlusSearch 行交互", () => {
  afterEach(unmountAll);

  it("行样式（单选）：选中行带底色，其余只给手型光标", () => {
    const pane = mountPlusSearch({ modelValue: picked(2), multiple: false });

    expect(pane.hook.rowStyle({ row: row(2) })).toEqual({
      cursor: "pointer",
      background: "var(--el-fill-color-light)"
    });
    expect(pane.hook.rowStyle({ row: row(3) })).toEqual({
      cursor: "pointer",
      background: ""
    });
  });

  it("行样式（多选）：都不带底色", () => {
    const pane = mountPlusSearch({ modelValue: [picked(2)] });

    expect(pane.hook.rowStyle({ row: row(2) })).toEqual({
      cursor: "pointer",
      background: ""
    });
  });

  it("点击行（单选）：写入 { pk, label }", () => {
    const pane = mountPlusSearch({ modelValue: picked(1), multiple: false });

    pane.hook.handleRowClick(row(2));

    expect(pane.selectValue.value).toEqual(picked(2));
  });

  it("点击行（多选）：不改动选中值", () => {
    const pane = mountPlusSearch({ modelValue: [picked(1)] });

    pane.hook.handleRowClick(row(2));

    expect(pane.selectValue.value).toEqual([picked(1)]);
  });

  it("确定：等下一帧后让下拉失焦", async () => {
    const pane = mountPlusSearch();
    expect(pane.blur).not.toHaveBeenCalled();

    await pane.hook.onSure();

    expect(pane.blur).toHaveBeenCalledTimes(1);
  });

  it("下拉实例尚未就位时点确定不报错", async () => {
    const pane = mountPlusSearch({ withSelect: false });

    await expect(pane.hook.onSure()).resolves.toBeUndefined();
  });
});
