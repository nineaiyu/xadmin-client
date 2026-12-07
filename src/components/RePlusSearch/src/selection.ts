import { getKeyList, isArray } from "@pureadmin/utils";
import type { PaginationProps } from "@pureadmin/table";
import type { PlusSearchProps } from "./types";

/**
 * 实体搜索下拉的选中逻辑（纯函数）：v-model 已选集合与内嵌列表勾选之间的合并、
 * 单选高亮的判定与分页缺省。hook（usePlusSearch）只负责把它们接到响应式状态上。
 */

/** 表格选择行：选中集合以 `pk` 为唯一键 */
export type SelectionRow = { pk?: number | string } & Record<string, unknown>;

/** 取值字段：字符串键，或按行求值的函数 */
export type ValueKey = string | ((row: SelectionRow) => unknown);

/** 按字段取值：函数形态按行调用，否则读行上的同名属性 */
export function formatValue(row: SelectionRow, key: ValueKey) {
  return typeof key === "function" ? key(row) : row[key];
}

/** 已选项的主键集合（v-model 非数组 = 单选或空值时没有可合并的集合） */
export function selectedPks(selectValue: unknown, valueKey: string): unknown[] {
  if (!isArray(selectValue)) return [];
  return getKeyList(selectValue as SelectionRow[], valueKey);
}

/** 单选形态下当前选中项的主键（多选 / 空值为 undefined） */
export function selectedPkOf(selected: unknown): number | string | undefined {
  return selected && typeof selected === "object" && "pk" in selected
    ? (selected as SelectionRow).pk
    : undefined;
}

/** 一轮勾选合并的输入 */
export interface MergeSelectionInput {
  /** 内嵌列表本轮勾选的行 */
  val: SelectionRow[];
  /** 内嵌列表当前的行数据（判定「取消勾选」只看当前页） */
  dataList: SelectionRow[];
  /** v-model 当前已选集合 */
  selected: SelectionRow[];
  /** 选中项 label 的取值字段 */
  labelKey: ValueKey;
  /**
   * 已选集合里主键所在的字段；行数据一侧固定按 `pk` 识别，
   * 调用侧统一以 `pk` 作主键（valueProps.value 缺省即 pk）
   */
  valueKey: string;
}

/**
 * 把内嵌列表的一轮勾选变化合并进已选集合：
 * - 本轮勾选里尚未选中的行追加为 `{ pk, label }`；
 * - 当前页里「已选但不在本轮勾选中」的行视为取消勾选，从集合移除；
 * - 其它页的选中项不受影响。
 *
 * @returns 合并后的集合；没有增删时原样返回 `selected`（同一引用，
 *   调用方据此避免无谓的 v-model 写入）
 */
export function mergeSelection({
  val,
  dataList,
  selected,
  labelKey,
  valueKey
}: MergeSelectionInput): SelectionRow[] {
  let next = selected;
  for (const row of val) {
    if (selectedPks(next, valueKey).indexOf(row.pk) === -1) {
      // 不可变更新：v-model 数组只经 update:modelValue 换新引用，
      // 父级按数组身份 / 浅监听时的更新才能被感知
      next = [...next, { pk: row.pk, label: formatValue(row, labelKey) }];
    }
  }
  const valPks = getKeyList(val, "pk");
  for (const row of dataList) {
    if (
      selectedPks(next, valueKey).indexOf(row.pk) > -1 &&
      valPks.indexOf(row.pk) === -1
    ) {
      next = next.filter(item => item.pk !== row.pk);
    }
  }
  return next;
}

/**
 * 内嵌列表的分页缺省：树形列表一次性铺开（每页 1000 条、只显示总数），
 * 普通列表每页 10 条；调用侧给定的分页配置逐项覆盖。
 */
export function createPagination(
  pagination: PlusSearchProps["pagination"],
  isTree: boolean | undefined
): PaginationProps {
  return {
    total: 0,
    pageSize: isTree ? 1000 : 10,
    currentPage: 1,
    pageSizes: [isTree ? 1000 : 10],
    layout: isTree ? "total" : "prev, pager, next, jumper, total",
    size: "small",
    background: true,
    ...pagination
  };
}
