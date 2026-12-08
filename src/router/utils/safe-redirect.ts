/**
 * 回跳目标防御性收紧（登录 redirect 参数 / 路由守卫共用）：
 *
 * - 只接受站内绝对路径（以 `/` 开头，排除 `//host` 协议相对地址）；
 * - 指向登录页自身的目标（`/login`、`/login?redirect=...`）一律回退——
 *   否则叠加并发 401 的 redirect 参数会形成 `/login?redirect=/login…` 自循环，
 *   登录成功后又被守卫送回登录页。
 */
export function safeRedirectTarget(value: unknown, fallback: string): string {
  const target = typeof value === "string" ? value.trim() : "";
  if (!target.startsWith("/") || target.startsWith("//")) return fallback;
  const path = target.split(/[?#]/, 1)[0];
  return path === "/login" ? fallback : target;
}
