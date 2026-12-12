/**
 * 布局 iframe 沙箱令牌解析。
 *
 * 同源 iframe 是**第一方受信内容**（后台菜单常配置内部页面，如接口文档 / 任务监控）：
 * 其内部请求需要携带会话 Cookie 并以同源身份访问 API，任何 sandbox 都会把文档降级为
 * 不透明来源（Origin: null），导致 schema / 监控数据请求被 CORS 或凭证策略拦下。
 * 因此同源返回 null（调用方摘除 sandbox 属性）；跨源保持完整沙箱能力；
 * 无法解析时按「非第一方」兜底（fail-closed，保留除 allow-same-origin 外的令牌）。
 */
const FRAME_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads";

const SANDBOX_WITHOUT_SAME_ORIGIN = FRAME_SANDBOX.replace(
  "allow-same-origin ",
  ""
);

/** 返回 sandbox 令牌串；null 表示第一方同源内容，调用方不设置 sandbox 属性 */
export function resolveFrameSandbox(
  src: string,
  origin: string
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(src, origin);
  } catch {
    // 无法判定来源时不按第一方处理（fail-closed）
    return SANDBOX_WITHOUT_SAME_ORIGIN;
  }
  if (parsed.origin === origin) {
    return null;
  }
  return FRAME_SANDBOX;
}
