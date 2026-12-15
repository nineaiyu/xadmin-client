/**
 * 认证豁免 URL 清单（同一份清单、两处消费，防的故障不同）：
 * ① 路由切换取消在途请求时豁免登录/刷新，
 *    误拦会让「刷新 token 的请求被路由取消」复发；
 * ② 请求拦截器 token 注入——无 token 不触发刷新，防「token 过期死循环」。
 * 清单同源：改一处漏一处会让两种故障各复发一种，故收敛为单一常量。
 */
const AUTH_EXEMPT_URLS = ["/api/identity/refresh", "/api/identity/login"];

/** 该请求是否属于认证豁免（按后缀匹配，兼容带 baseURL 前缀的 url） */
export function isAuthExemptUrl(url: string | undefined): boolean {
  return AUTH_EXEMPT_URLS.some(pattern => (url ?? "").endsWith(pattern));
}
