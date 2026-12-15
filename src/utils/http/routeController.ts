import { isAuthExemptUrl } from "./authExempt";
import { registerPending } from "./routeCancel";
import type { PureHttpRequestConfig } from "./types.d";

/**
 * 为请求挂载路由级 AbortController（blob 下载与登录/刷新白名单豁免）。
 *
 * 返回 `null` 表示该请求不参与「路由切换取消在途请求」。
 */
export function attachRouteController(
  config: PureHttpRequestConfig
): AbortController | null {
  if (config.skipRouteCancel || config.responseType === "blob") return null;
  if (isAuthExemptUrl(config.url)) return null;
  const controller = new AbortController();
  config.signal = controller.signal;
  registerPending(controller);
  return controller;
}
