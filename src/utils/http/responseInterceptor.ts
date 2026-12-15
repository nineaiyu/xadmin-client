import Axios, { type AxiosInstance } from "axios";

import { isSuccess } from "@/api/types";

import NProgress from "../progress";
import { httpInitConfig } from "./config";
import { deletePendingApproval } from "./pendingApproval";
import type { PureHttpError, PureHttpResponse } from "./types.d";

/** 响应拦截：进度条收尾、审批令牌消费回调、按 content-type 拆分业务数据与响应壳 */
export function registerResponseInterceptor(instance: AxiosInstance): void {
  instance.interceptors.response.use(
    (response: PureHttpResponse) => {
      const $config = response.config;
      // 关闭进度条动画
      NProgress.done();
      // 携审批令牌的请求消费成功（业务码 1000）：按请求期写入的 key 清除暂存令牌
      // （一次性通行；不能重算 key——axios 已把 config.data 改成序列化字符串）
      const approvalKeyOfRequest = $config._approvalKey;
      if (approvalKeyOfRequest && isSuccess(response.data)) {
        deletePendingApproval(approvalKeyOfRequest);
      }
      // 优先判断post/get等方法是否传入回调，否则执行初始化设置等回调
      if (typeof $config.beforeResponseCallback === "function") {
        $config.beforeResponseCallback(response);
        return response.data;
      }
      if (httpInitConfig.beforeResponseCallback) {
        httpInitConfig.beforeResponseCallback(response);
        return response.data;
      }
      // 下载文件
      // content-type 可能带 charset（application/json; charset=utf-8），
      // 严格相等会把全部 JSON 响应误判为文件下载（静默破坏消费方）
      if (
        String(response.headers["content-type"] ?? "").includes(
          "application/json"
        )
      ) {
        return response.data;
      } else {
        return response;
      }
    },
    (error: PureHttpError) => {
      const $error = error;
      $error.isCancelRequest = Axios.isCancel($error);
      // 关闭进度条动画
      NProgress.done();
      // 所有的响应异常 区分来源为取消请求/非取消请求
      return Promise.reject($error);
    }
  );
}
