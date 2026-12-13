import { isFunction } from "@pureadmin/utils";
import type { TableColumnLike } from "./utils";
import type { TablePrefs } from "./tablePrefsStorage";

const labelOf = (column: TableColumnLike) =>
  typeof column?.label === "string" ? column.label : "";

/**
 * 表格初始密度：页面手动切换过的（tablePrefs 里有 size）保持各自选择，
 * 否则跟随全局界面密度偏好（configure.uiSize，default / small）。
 */
export function resolveInitialTableSize(
  saved: string | undefined,
  globalUiSize: string | undefined
): string {
  if (saved) return saved;
  return globalUiSize === "small" ? "small" : "default";
}

/**
 * 应用已保存偏好（自 useTablePrefs.ts 抽出）：无偏好时零变化；
 * 列用 label（i18n key）作为稳定标识——切换语言不改偏好，列被删除或无 label
 * 的列静默忽略。返回偏好中的密度（调用方写回 ref）。
 */
export function applyTablePrefs(
  saved: TablePrefs,
  columns: TableColumnLike[]
): { size?: string } {
  if (!columns?.length) return {};
  if (Array.isArray(saved.hidden)) {
    columns.forEach(column => {
      const label = labelOf(column);
      if (!label) return;
      // 函数式 hide 由元数据按运行状态决定（列设置面板 filterColumns 同口径），
      // 偏好不得把它改写成布尔：改写成 false 会让「本应始终隐藏」的列重新出现
      if (isFunction(column?.hide)) return;
      column.hide = saved.hidden?.includes(label) ?? false;
    });
  }
  if (Array.isArray(saved.order) && saved.order.length) {
    const rank = new Map(saved.order.map((label, index) => [label, index]));
    const sorted = columns.filter(column => labelOf(column));
    sorted.sort((left, right) => {
      const leftRank = rank.get(labelOf(left));
      const rightRank = rank.get(labelOf(right));
      if (leftRank === undefined && rightRank === undefined) return 0;
      if (leftRank === undefined) return 1;
      if (rightRank === undefined) return -1;
      return leftRank - rightRank;
    });
    // 重排只回填到有 label 的列原有位置：无 label 的列（框架注入的选择列等，
    // 不入已存列序）原位不动，否则会被当作未登记列甩到队尾
    let cursor = 0;
    columns.forEach((column, index) => {
      if (!labelOf(column)) return;
      columns[index] = sorted[cursor];
      cursor += 1;
    });
  }
  return { size: saved.size };
}
