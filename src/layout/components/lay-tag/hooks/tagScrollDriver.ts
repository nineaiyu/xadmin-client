import { isEqual, isAllEmpty } from "@pureadmin/utils";
import type { RouteLocationNormalizedLoaded } from "vue-router";
import type { RouteConfigs } from "../../../types";

/** 匹配激活标签时用到的路由信息 */
type ActiveRoute = Pick<
  RouteLocationNormalizedLoaded,
  "path" | "query" | "params"
>;

/** 激活标签的下标：有查询串按查询串匹配，其次按路径参数，否则按路径匹配 */
export function findActiveTagIndex(
  route: ActiveRoute,
  tags: RouteConfigs[]
): number {
  return tags.findIndex(item => {
    if (!isAllEmpty(route.query)) {
      return isEqual(route.query, item.query);
    } else if (!isAllEmpty(route.params)) {
      return isEqual(route.params, item.params);
    } else {
      return route.path === item.path;
    }
  });
}

/**
 * 按帧平滑滚动：每帧走固定距离直到走完 |offset|；连续调用会取消上一轮
 * （连续 wheel 会起新循环：必须取消上一个，避免帧率叠加），卸载时取消未完成的一轮。
 */
export function createSmoothScroller(step: (offset: number) => void) {
  let raf: number | null = null;
  const cancel = () => {
    if (raf !== null) cancelAnimationFrame(raf);
  };
  const start = (offset: number) => {
    cancel();
    // 每帧滚动的距离
    const scrollAmount = 20;
    let remaining = Math.abs(offset);

    const scrollStep = () => {
      const stepOffset = Math.sign(offset) * Math.min(scrollAmount, remaining);
      step(stepOffset);
      remaining -= Math.abs(stepOffset);

      if (remaining > 0) {
        raf = requestAnimationFrame(scrollStep);
      } else {
        raf = null;
      }
    };

    raf = requestAnimationFrame(scrollStep);
  };
  return { start, cancel };
}
