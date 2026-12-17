import { BaseRequest } from "@/api/base";
import { http } from "@/utils/http";
import type { DetailResult } from "@/api/types";

/** 扩展管理问题条目（归档校验 / 安装 / 移除失败等） */
export type ExtensionAdminProblem = {
  code: string;
  message: string;
  package?: string;
  module?: string;
  path?: string;
};

/** 已安装 runtime 扩展条目 */
export type InstalledExtension = {
  id: string;
  version: string;
  path: string;
  manifest_path: string;
  layout: string;
  trust: string;
  trusted: boolean;
  signed: boolean;
};

/** 扩展列表载荷 */
export type ExtensionAdminListData = {
  ok: boolean;
  dir: string;
  count: number;
  extensions: InstalledExtension[];
  problems: ExtensionAdminProblem[];
};

/** 安装选项（force = 覆盖同版本已安装扩展） */
export type ExtensionInstallOptions = {
  force?: boolean;
};

/** 安装结果载荷 */
export type ExtensionInstallData = {
  ok: boolean;
  action: string;
  id: string;
  version: string;
  path: string;
  manifest_path: string;
  dir: string;
  trust: string;
  signed: boolean;
  policy: string;
  warnings: string[];
  problems: ExtensionAdminProblem[];
};

/** 移除结果载荷 */
export type ExtensionRemoveData = {
  ok: boolean;
  action: string;
  id: string;
  version: string;
  path: string;
  removed: string[];
  dir: string;
  problems: ExtensionAdminProblem[];
};

/**
 * 扩展管理面板自行展示错误（toast 一次 + 内联 detail/problems），
 * 请求跳过全局错误提示避免重复弹窗。
 */
const QUIET_REQUEST_CONFIG = { skipErrorMessage: true };

class ExtensionAdminApi extends BaseRequest {
  /** 已安装 runtime 扩展列表 */
  list = () => {
    return this.request<DetailResult<ExtensionAdminListData>>(
      "get",
      {},
      {},
      `${this.baseApi}`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 上传 zip 归档安装（可选强制覆盖同版本） */
  install = (file: File, options: ExtensionInstallOptions = {}) => {
    const form = new FormData();
    form.append("file", file);
    form.append("force", options.force ? "true" : "false");
    return http.upload<DetailResult<ExtensionInstallData>, FormData>(
      `${this.baseApi}/install`,
      {},
      form,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 移除指定版本或该 id 的全部扩展 */
  remove = (id: string, version?: string) => {
    const data: Record<string, string> = { id };
    if (version) data.version = version;
    return this.request<DetailResult<ExtensionRemoveData>>(
      "post",
      {},
      data,
      `${this.baseApi}/remove`,
      QUIET_REQUEST_CONFIG
    );
  };
}

export const extensionAdminApi = new ExtensionAdminApi(
  "/api/xadmin/extensions-admin"
);
