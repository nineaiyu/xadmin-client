import type { AxiosInstance, InternalAxiosRequestConfig } from "axios";

import { isCookieAuthSession, setApiLanguage } from "@/utils/auth";
import { getCaptchaFingerprint } from "@/utils/captchaSignal/env";

import NProgress from "../progress";
import { isAuthExemptUrl } from "./authExempt";
import { attachBearerToken } from "./bearerAuth";
import { httpInitConfig } from "./config";
import { approvalKey, takePendingApproval } from "./pendingApproval";
import type { PureHttpRequestConfig } from "./types.d";

/** 请求拦截：语言、凭证、环境指纹、进度条与审批令牌注入 */
export function registerRequestInterceptor(instance: AxiosInstance): void {
  instance.interceptors.request.use(
    async (
      config: PureHttpRequestConfig
    ): Promise<InternalAxiosRequestConfig> => {
      setApiLanguage(config);
      // Cookie 会话模式：token 在 HttpOnly Cookie（JS 不可读），凭证由浏览器自动
      // 携带——跨域部署须显式 withCredentials 才会带 Cookie（同源是 no-op）。
      // 不拼 Authorization 头、不触发本地无感刷新（刷新由 401-40001 策略经
      // 刷新端点的 Cookie 双读轮换，见 errorStrategies / refreshToken）
      if (isCookieAuthSession()) {
        config.withCredentials = true;
      }
      // 票据弱绑定：业务请求携带环境指纹（服务端只存哈希，缺失时跳过比对）
      if (typeof window !== "undefined" && config.headers) {
        config.headers["X-Captcha-Fp"] = getCaptchaFingerprint();
      }
      // 开启进度条动画
      NProgress.start();
      // 敏感操作审批重发：同指纹请求携带暂存的审批令牌（审批通过后重发即消费）。
      // 必须在 beforeRequestCallback 早退之前执行，否则带回调的请求永不携带审批头。
      // key 落在 config 上供响应期按原样删除（响应期 config.data 已被 axios 改写）
      const approvalKeyValue = approvalKey(
        config.method,
        config.url,
        config.data
      );
      // 请求期指纹固定到 config：响应/异常阶段 config.data 已被 axios 改写，
      // 只能靠这里写入的 key 做暂存与删除（空 key = 不参与指纹，如 FormData）
      if (approvalKeyValue) {
        config._approvalKey = approvalKeyValue;
      }
      const approvalId = takePendingApproval(approvalKeyValue);
      if (approvalId) {
        config.headers!["X-Approval-Id"] = approvalId;
      }
      // 优先判断post/get等方法是否传入回调，否则执行初始化设置等回调
      if (typeof config.beforeRequestCallback === "function") {
        config.beforeRequestCallback(config);
        return config as InternalAxiosRequestConfig;
      }
      if (httpInitConfig.beforeRequestCallback) {
        httpInitConfig.beforeRequestCallback(config);
        return config as InternalAxiosRequestConfig;
      }
      /**
       * 请求白名单，放置一些不需要`token`的接口（通过设置请求白名单，防止`token`过期后再请求造成的死循环问题）。
       * Cookie 会话模式同白名单处理：token 不可读、无需拼头，凭证随 Cookie 自动
       * 携带；过期轮换由 401-40001 策略统一触发（避免每个请求都先打一遍刷新端点）
       */
      return isAuthExemptUrl(config.url) || isCookieAuthSession()
        ? (config as InternalAxiosRequestConfig)
        : attachBearerToken(config);
    },
    error => {
      return Promise.reject(error);
    }
  );
}
