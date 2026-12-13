import { transformI18n } from "@/plugins/i18n";
import { message } from "@/utils/message";
import { announce } from "@/utils/announcer";

/**
 * 传输层错误（无 HTTP 响应）的展示文案归一。
 *
 * axios 的 `message` 是库内英文（"Network Error" / "timeout of 60000ms exceeded"），
 * 直接弹给终端用户既不本地化也无法指导操作；这里按错误码归一为词条文案，
 * 只有无法识别（后端/浏览器自定义 message）时才回退原文，保留排查通道。
 */
export function resolveTransportErrorText(error: unknown): string {
  const err = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof err.code === "string" ? err.code : "";
  const raw = typeof err.message === "string" ? err.message.trim() : "";
  if (code === "ECONNABORTED" || code === "ETIMEDOUT" || /timeout/i.test(raw)) {
    return transformI18n("http.timeout");
  }
  if (code === "ERR_NETWORK" || /^network error$/i.test(raw)) {
    return transformI18n("http.networkError");
  }
  return raw || transformI18n("http.requestFailed");
}

/** 传输层错误统一提示（toast + 读屏播报），供 send() 的「无响应」分支单点调用 */
export function notifyTransportError(error: unknown): void {
  const text = resolveTransportErrorText(error);
  message(text, { type: "error" });
  announce(text);
}

/**
 * 业务 detail 缺失时的兜底文案。
 *
 * 401 这类会话类错误的响应体常为空（网关直接返回 401 / 空 body），
 * 直接弹 `detail` 会得到空提示框；此处按词条兜底，保证提示可读。
 */
export function resolveDetailOrFallback(
  detail: string,
  fallbackKey: string
): string {
  return detail.trim() || transformI18n(fallbackKey);
}
