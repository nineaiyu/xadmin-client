import type { ButtonsCallBackParams } from "./types";

/**
 * 按钮异步动作 → onClick 包装：执行期间置位按钮 loading（框架 holder），
 * Promise 结束自动复位；执行中重复点击直接忽略（防连点重复提交）。
 *
 * 用法：`onClick: withButtonLoading(() => syncRepo())`
 */
export function withButtonLoading(task: () => Promise<unknown>) {
  return ({ loading }: Pick<ButtonsCallBackParams, "loading">) => {
    if (loading.value) return;
    loading.value = true;
    return task().finally(() => {
      loading.value = false;
    });
  };
}
