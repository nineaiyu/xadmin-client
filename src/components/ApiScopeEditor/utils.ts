/**
 * 接口范围编辑器纯逻辑（可单测）：
 * - 自定义条目文本 ↔ 条目数组（一行一条）
 * - 勾选与自定义合并（保序去重）
 * - 历史条目分流（命中选项进勾选，其余进自定义，保证打开编辑不丢条目）
 */

import { mergeUnique } from "@/utils/unique";

/** 自定义条目文本 → 条目数组（逐行去空白、丢空行） */
export function splitCustomItems(text: string): string[] {
  return String(text ?? "")
    .split("\n")
    .map(item => item.trim())
    .filter(Boolean);
}

/** 合并勾选与自定义条目（保序去重） */
export function mergeScopes(picked: string[], custom: string[]): string[] {
  return mergeUnique(picked, custom);
}

/** 历史条目分流：命中选项的进勾选，其余（正则/白名单/历史手填）进自定义 */
export function splitSavedScopes(
  saved: string[],
  known: Set<string>
): { picked: string[]; rest: string[] } {
  return {
    picked: saved.filter(item => known.has(item)),
    rest: saved.filter(item => !known.has(item))
  };
}
