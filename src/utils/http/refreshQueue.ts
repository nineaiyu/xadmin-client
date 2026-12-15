import { formatToken } from "@/utils/auth";

import { resolveDetailOrFallback } from "./transportError";
import type { PureHttpRequestConfig } from "./types.d";

/** 待重放请求的回调；入参为 `null` 表示刷新失败，需以拒绝收尾 */
type ReplayCallback = (token: string | null) => void;

/** `token` 过期后暂存待执行的请求 */
let replayQueue: ReplayCallback[] = [];
/** 防止重复刷新 `token`（同一时刻只允许一个刷新在途） */
let refreshInFlight = false;

export function isRefreshInFlight(): boolean {
  return refreshInFlight;
}

export function setRefreshInFlight(value: boolean): void {
  refreshInFlight = value;
}

/**
 * 排队等待刷新结果（重连原始请求）。
 *
 * 刷新失败以统一失败壳拒绝，避免 Promise 永久挂起：调用方始终拿到 `{code, detail}`
 * 契约；`_refreshFailed` 供 send 静默收尾，避免重复提示。
 */
export function enqueueRefreshReplay(
  config: PureHttpRequestConfig
): Promise<PureHttpRequestConfig> {
  return new Promise((resolve, reject) => {
    replayQueue.push((token: string | null) => {
      if (!token) {
        reject({
          code: 401,
          detail: resolveDetailOrFallback("", "http.sessionExpired"),
          _refreshFailed: true
        });
        return;
      }
      config.headers!["Authorization"] = formatToken(token);
      resolve(config);
    });
  });
}

/** 统一落定暂存请求：先清空队列再按结果回调，保证每个排队 Promise 必然 settle */
export function flushRefreshQueue(token: string | null): void {
  const queue = replayQueue;
  replayQueue = [];
  queue.forEach(cb => cb(token));
}
