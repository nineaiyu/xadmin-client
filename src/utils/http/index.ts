import type { AxiosInstance, AxiosRequestConfig, AxiosResponse } from "axios";

import { autoDownloadByUrl } from "./autoDownload";
import { createAxiosInstance } from "./config";
import { registerRequestInterceptor } from "./requestInterceptor";
import { registerResponseInterceptor } from "./responseInterceptor";
import { attachRouteController } from "./routeController";
import { unregisterPending } from "./routeCancel";
import { sendRequest } from "./sendRequest";
import type { PureHttpRequestConfig, RequestMethods } from "./types.d";

// 敏感操作审批令牌暂存逻辑独立在 ./pendingApproval：该模块同时被用户 store
// （登出清理）引用，定义在此会形成 store ↔ http 循环依赖；此处转出保持既有调用点
export { clearPendingApprovals } from "./pendingApproval";

/**
 * http 层对外门面：实例创建、公开请求方法（get/post/upload/download/autoDownload）。
 *
 * 职责拆分（同目录）：
 * - `config` 默认配置与 axios 实例；`authExempt` 认证豁免清单；
 * - `requestInterceptor` / `bearerAuth` / `refreshQueue` 请求拦截、鉴权头与刷新排队重放；
 * - `responseInterceptor` 响应拦截；`sendRequest` 请求执行与统一错误归一；
 * - `routeController` 路由切换取消登记。
 */
class PureHttp {
  /** 保存当前`Axios`实例对象（拦截器与请求共用一个实例） */
  private static axiosInstance: AxiosInstance = createAxiosInstance();

  constructor() {
    registerRequestInterceptor(PureHttp.axiosInstance);
    registerResponseInterceptor(PureHttp.axiosInstance);
  }

  /** 通用请求工具函数 */
  public request<T>(
    method: RequestMethods,
    url: string,
    param?: AxiosRequestConfig,
    axiosConfig?: PureHttpRequestConfig
  ): Promise<T> {
    const config = {
      method,
      url,
      ...param,
      ...axiosConfig
    } as PureHttpRequestConfig;
    const controller = attachRouteController(config);
    return sendRequest<T>(PureHttp.axiosInstance, config).finally(() => {
      if (controller) unregisterPending(controller);
    });
  }

  /** 单独抽离的`post`工具函数 */
  public post<T, P>(
    url: string,
    params?: AxiosRequestConfig<P>,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>("post", url, params, config);
  }

  /** 单独抽离的`get`工具函数 */
  public get<T, P>(
    url: string,
    params?: AxiosRequestConfig<P>,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>("get", url, params, config);
  }

  public upload<T, P>(
    url: string,
    /** 查询参数袋，运行时直接展开为请求的 `params` */
    params?: object,
    data?: P,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>(
      "post",
      url,
      { data, params },
      {
        headers: {
          "Content-Type": "multipart/form-data"
        },
        ...config
      }
    );
  }

  public download<T>(
    url: string,
    /** 查询参数袋，运行时直接展开为请求的 `params` */
    params?: object,
    config?: PureHttpRequestConfig
  ): Promise<T> {
    return this.request<T>(
      "get",
      url,
      { params },
      {
        responseType: "blob",
        // 下载不沿用 60s 全局超时：导出/附件常超过该时长，超时会中止大文件传输；
        // 仍保留有界超时（10 分钟），避免连接挂死无反馈。调用方可经 config 覆盖。
        timeout: 600000,
        ...config
      }
    );
  }

  public autoDownload(
    url: string,
    filename?: string,
    /** 查询参数袋，运行时直接展开为请求的 `params` */
    params?: object,
    config?: PureHttpRequestConfig
  ): Promise<void> {
    return autoDownloadByUrl(
      (target, query, requestConfig) =>
        this.download<AxiosResponse<Blob> | Blob>(target, query, requestConfig),
      url,
      filename,
      params,
      config
    );
  }
}

export const http = new PureHttp();
