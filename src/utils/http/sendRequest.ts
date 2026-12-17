import Axios, { type AxiosInstance } from "axios";

import { announce } from "@/utils/announcer";
import { message } from "@/utils/message";

import { sanitizeDetail } from "./detailGuard";
import { normalizeErrorBody } from "./errorBody";
import {
  SEND_ERROR_STRATEGIES,
  type SendErrorContext
} from "./errorStrategies";
import * as transportError from "./transportError";
import type { PureHttpRequestConfig } from "./types.d";

/**
 * 请求执行与统一错误处理（412 重发时复用同一 config 以防递归弹窗）。
 *
 * 自实例方法抽出为模块函数：`resend` 递归回到本函数，语义与类方法版本一致；
 * 实例由调用方注入，保证与拦截器挂在同一 `Axios` 实例上。
 */
export function sendRequest<T>(
  instance: AxiosInstance,
  config: PureHttpRequestConfig
): Promise<T> {
  // 单独处理自定义请求/响应回调
  return new Promise((resolve, reject) => {
    instance
      // 第二泛型显式声明响应类型：响应拦截器已把响应壳拆成业务数据（运行时即 T），
      // 以此把运行时事实反映到类型层，避免双重断言
      .request<unknown, T>(config)
      .then(response => {
        resolve(response as T);
      })
      .catch(async error => {
        // 路由切换主动取消的请求静默失败，不打扰用户
        if (Axios.isCancel(error) || error.code === "ERR_CANCELED") {
          reject(error);
          return;
        }
        // token 刷新失败导致的排队拒绝：已在刷新失败处统一提示并跳登录，这里静默收尾
        if (error?._refreshFailed) {
          reject(error);
          return;
        }
        const data = (await normalizeErrorBody(
          error.response?.data
        )) as SendErrorContext["data"];
        if (error.response && error.response.status) {
          // 状态码/业务类型分发：命中策略即已落定 Promise，未命中走默认兜底
          const ctx: SendErrorContext = {
            config,
            status: error.response.status,
            statusText: error.response.statusText,
            data,
            headers: error.response.headers,
            // 412-MFA 验证通过后经 send 重发，保留统一错误处理（同一 config 防递归弹窗）
            resend: () => sendRequest<T>(instance, config),
            reissue: () => instance.request<unknown, unknown>(config),
            resolve: value => resolve(value as T),
            reject
          };
          for (const strategy of SEND_ERROR_STRATEGIES) {
            if (strategy.match(ctx) && strategy.handle(ctx)) return;
          }
          if (!config.skipErrorMessage) {
            // detail 展示前过统一防线（脱敏 + 截断，原文留在控制台），
            // 缺失时按词条兜底，不透出 axios 的英文 statusText（Bad Request 等）
            const detail = transportError.resolveDetailOrFallback(
              sanitizeDetail(String(data?.detail ?? "")),
              "http.requestFailed"
            );
            message(detail, { type: "error" });
            // 读屏播报：全局兜底错误提示同步播报到 aria-live 区域
            announce(detail);
          }
          // 拒绝原因用归一后的响应体：Blob 响应（下载链路）在此已解析成
          // {code, detail}，否则调用方拿到的是 Blob，破坏错误体契约
          reject(data);
        } else {
          // 无 HTTP 响应（网络中断 / 超时）：axios 的英文原文不直接展示给用户
          if (!config.skipErrorMessage) {
            transportError.notifyTransportError(error);
          }
          reject(error);
        }
      });
  });
}
