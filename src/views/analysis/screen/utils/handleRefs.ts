import type { Ref } from "vue";

/**
 * 模板 ref 句柄收集（轮播卡片与画布窗格共用同一口径）。
 *
 * Vue 在卸载、轮播切页、卡列表变化时会以 `null` 回调模板 ref：此时必须删除条目，
 * 只写不删会让失效句柄长期留在表里，定时刷新与数据帧注入会打到已卸载的组件上。
 * 返回值直接绑定到模板的 `:ref`（每个 key 一个回调）。
 */
export function collectHandle<T>(
  store: Ref<Record<string, T | undefined>>,
  key: string
): (el: unknown) => void {
  return el => {
    if (el) store.value[key] = el as T;
    else delete store.value[key];
  };
}
