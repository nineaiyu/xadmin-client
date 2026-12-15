import Axios, { type AxiosInstance, type AxiosRequestConfig } from "axios";
import { stringify } from "qs";

import type { PureHttpRequestConfig } from "./types.d";

// 相关配置请参考：www.axios-js.com/zh-cn/docs/#axios-request-config-1

/**
 * multipart/form-data 对象展开序列化（FormData 上传协议 v1 唯一收敛点）。
 *
 * 嵌套对象按点分键拆分成表单字段（a.0.b → a[0][b] 语义），后端
 * AxiosMultiPartParser（server common/drf/parsers/axios_form_data.py）
 * 按同一规则还原。协议细节与示例见 xadmin-docs
 * `advanced/form-data-upload.md`；换用/手写 FormData 时
 * 必须保持此键格式，否则含文件表单的服务端解析会错位。
 */
const FORM_SERIALIZER = { indexes: null, dots: true };

const defaultConfig: AxiosRequestConfig = {
  baseURL: import.meta.env.VITE_API_DOMAIN,
  // 请求超时时间
  timeout: 60000,
  headers: {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "X-Requested-With": "XMLHttpRequest"
  },
  // 数组格式参数序列化（https://github.com/axios/axios/issues/5142）
  // 自动转换为ids=1&ids=2&ids=3这种形式
  paramsSerializer: params => {
    return stringify(params, { arrayFormat: "repeat" });
  },
  formSerializer: FORM_SERIALIZER
};

/**
 * 全局初始化配置对象（`beforeRequestCallback` / `beforeResponseCallback` 的兜底来源）。
 *
 * 拦截器与实例共用同一份引用：改动仍须走 `http` 实例的既有入口，避免出现第二套配置机制。
 */
export const httpInitConfig: PureHttpRequestConfig = {};

/** 创建 http 层唯一的 `Axios` 实例（默认配置在此收敛） */
export function createAxiosInstance(): AxiosInstance {
  return Axios.create(defaultConfig);
}
