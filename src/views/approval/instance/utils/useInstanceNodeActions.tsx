import type { TFunction } from "./instanceFormShared";
import { createNodeActionOpeners } from "./instanceNodeActionOpeners";

/**
 * 审批实例节点动作弹窗：加签 / 减签 / 退回 / 转交。
 * 自 useInstanceActions 拆出（行为不变）；接线实现在 instanceNodeActionOpeners.ts。
 */
export function useInstanceNodeActions({
  t,
  refresh
}: {
  t: TFunction;
  refresh: () => void;
}) {
  return createNodeActionOpeners({ t, refresh });
}
