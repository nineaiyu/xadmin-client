import { computed, type Ref } from "vue";
import type { RePlusPageProps } from "./types";

/** RePlusPage 框架态：denied / error / ready（loading 与 empty 由表格自身承载） */
export type PageState = "denied" | "error" | "ready";

/**
 * 解析列表页框架态。
 *
 * - 无 list 权限优先显示拒绝态，请求失败显示错误态；
 * - 其余交给表格的 loading / empty，避免改变既有表头与批量入口。
 */
export function resolveFrameworkState({
  hasList,
  loadError
}: {
  hasList: boolean;
  loadError: string;
}): PageState {
  if (!hasList) return "denied";
  if (loadError) return "error";
  return "ready";
}

/** 组件侧接线：框架态计算。 */
export function usePageState(props: RePlusPageProps, loadError: Ref<string>) {
  const frameworkState = computed(() =>
    resolveFrameworkState({
      hasList: Boolean(props.auth?.list),
      loadError: loadError.value
    })
  );
  return { frameworkState };
}
