import type { InternalAxiosRequestConfig } from "axios";

import {
  formatToken,
  getRefreshToken,
  getToken,
  removeToken
} from "@/utils/auth";
import { message } from "@/utils/message";

import {
  enqueueRefreshReplay,
  flushRefreshQueue,
  isRefreshInFlight,
  setRefreshInFlight
} from "./refreshQueue";
import { refreshAccessToken } from "./refreshToken";
import { redirectToLogin } from "./redirect";
import type { PureHttpRequestConfig } from "./types.d";

/**
 * Header 会话模式：拼 Authorization 头；本地无 token 时经单飞刷新换新后排队重发。
 *
 * Cookie 会话模式不会走到这里（token 不可读，凭证随 Cookie 自动携带）。
 */
export function attachBearerToken(
  config: PureHttpRequestConfig
): Promise<InternalAxiosRequestConfig> {
  return new Promise(resolve => {
    const token = getToken();
    if (token) {
      config.headers!["Authorization"] = formatToken(token);
      resolve(config as InternalAxiosRequestConfig);
      return;
    }
    const refresh_token = getRefreshToken();
    if (!refresh_token) {
      resolve(config as InternalAxiosRequestConfig);
      return;
    }
    if (!isRefreshInFlight()) {
      setRefreshInFlight(true);
      // 与 WebSocket 重连共享同一单飞刷新（见 ./refreshToken）
      refreshAccessToken()
        .then(outcome => {
          if (outcome.ok) {
            const token = outcome.data.access;
            config.headers!["Authorization"] = formatToken(token);
            flushRefreshQueue(token);
            return;
          }
          // 刷新失败：http 层已负责提示（401 策略带业务 detail，
          // 网络异常走 send 兜底）；这里只补「HTTP 200 + 业务码
          // 失败」这一种没有 http 层提示的路径，避免同一次失败
          // 连弹两次（旧实现在此重算文案，对象会被渲染成
          // [object Object]）。排队请求统一以失败收尾并跳登录。
          if (!outcome.error && outcome.detail) {
            message(outcome.detail, { type: "warning" });
          }
          flushRefreshQueue(null);
          removeToken();
          redirectToLogin();
        })
        .finally(() => {
          setRefreshInFlight(false);
        });
    }
    resolve(
      enqueueRefreshReplay(config) as Promise<InternalAxiosRequestConfig>
    );
  });
}
