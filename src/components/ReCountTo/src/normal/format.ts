import { isNumber } from "@pureadmin/utils";

/** 数字格式化参数（与组件同名 props 一一对应） */
export interface FormatOptions {
  decimals: number;
  decimal: string;
  separator: string;
  prefix: string;
  suffix: string;
}

/** 千分位分组：从整数部分末位起每三位一组 */
const GROUPING = /(\d+)(\d{3})/;

/**
 * 格式化展示值：定小数位 → 拼小数点符号 → 千分位分组 → 拼前后缀。
 * 分隔符为空或为数字时不分组。
 */
export function formatNumber(
  value: number | string,
  options: FormatOptions
): string {
  const { decimals, decimal, separator, prefix, suffix } = options;
  const parts = Number(value).toFixed(decimals).split(".");
  let integer = parts[0];
  const fraction = parts.length > 1 ? decimal + parts[1] : "";
  if (separator && !isNumber(separator)) {
    while (GROUPING.test(integer)) {
      integer = integer.replace(GROUPING, `$1${separator}$2`);
    }
  }
  return prefix + integer + fraction + suffix;
}
