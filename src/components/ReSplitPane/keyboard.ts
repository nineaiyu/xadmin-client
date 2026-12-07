import type { ContextProps } from "./index.tsx";

/**
 * 键盘调比例的目标值：方向键 ±1%（Shift ±5%），Home / End 到最小 / 最大允许位。
 * 未映射的按键（含与分栏方向垂直的方向键）返回 null，调用方不处理。
 */
export function resolveKeyboardPercent(
  event: Pick<KeyboardEvent, "key" | "shiftKey">,
  percent: number,
  split: ContextProps["split"],
  minPercent: number
): number | null {
  const step = event.shiftKey ? 5 : 1;
  const max = 100 - minPercent;
  let next: number | null = null;
  if (event.key === "Home") next = minPercent;
  else if (event.key === "End") next = max;
  else if (split === "vertical" && event.key === "ArrowLeft")
    next = percent - step;
  else if (split === "vertical" && event.key === "ArrowRight")
    next = percent + step;
  else if (split !== "vertical" && event.key === "ArrowUp")
    next = percent - step;
  else if (split !== "vertical" && event.key === "ArrowDown")
    next = percent + step;
  if (next === null) return null;
  return Math.min(max, Math.max(minPercent, next));
}
