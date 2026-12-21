import { BaseRequest } from "@/api/base";
import { http } from "@/utils/http";
import type { DetailResult } from "@/api/types";

/** 宿主问题条目（清单校验 / 依赖解析 / 同步失败等） */
export type RuntimePluginProblem = {
  code: string;
  message: string;
  package?: string;
  module?: string;
  path?: string;
};

/** 运行时插件列表项 */
export type RuntimePluginItem = {
  id: string;
  version: string;
  state: string;
  enabled: boolean;
  desired_enabled: boolean;
  available: boolean;
  path: string;
  error: string;
};

/** 插件列表载荷 */
export type RuntimePluginListData = {
  ok: boolean;
  dir: string;
  order: string[];
  plugins: RuntimePluginItem[];
  problems: RuntimePluginProblem[];
};

/** 健康计数 */
export type RuntimePluginHealthCounts = {
  total: number;
  available: number;
  enabled: number;
  errors: number;
};

/** 宿主健康快照 */
export type RuntimePluginHealthData = {
  ok: boolean;
  root: string;
  watching: boolean;
  order: string[];
  counts: RuntimePluginHealthCounts;
  plugins: RuntimePluginItem[];
  problems: RuntimePluginProblem[];
  manager: Record<string, unknown>;
};

/** 生命周期 / 归档操作结果载荷（启停、重载、安装与升级共用） */
export type RuntimePluginOperationData = {
  ok: boolean;
  action?: string;
  id?: string;
  package_id?: string;
  version?: string;
  path?: string;
  enabled?: boolean;
  plugin?: RuntimePluginItem | null;
  /** 运行时插件清单摘要（retrieve 返回，含声明的 permissions 列表） */
  manifest?: {
    permissions?: string[];
    [key: string]: unknown;
  } | null;
  error?: string;
  problems?: RuntimePluginProblem[];
  order?: string[];
  plugins?: RuntimePluginItem[];
};

/** 托管包显式授权记录（GET/PUT /api/xadmin/plugins/<id>/grants） */
export type RuntimePluginGrant = {
  package_id?: string;
  permission: string;
  granted_by?: string;
  reason?: string;
  created_at?: string;
};

/** 托管包授权读写结果载荷 */
export type RuntimePluginGrantsData = {
  ok: boolean;
  package_id: string;
  grants: RuntimePluginGrant[];
  error?: string;
  problems?: RuntimePluginProblem[];
};

/** 安装选项（enable = 安装后启用；force = 覆盖已有插件） */
export type RuntimePluginInstallOptions = {
  enable?: boolean;
  force?: boolean;
};

/**
 * 插件管理面板自行展示错误（toast 一次 + 内联 detail/problems），
 * 请求跳过全局错误提示避免重复弹窗。
 */
const QUIET_REQUEST_CONFIG = { skipErrorMessage: true };

class PluginRuntimeApi extends BaseRequest {
  /** 运行时插件列表（插件条目、依赖加载顺序与宿主问题） */
  list = () => {
    return this.request<DetailResult<RuntimePluginListData>>(
      "get",
      {},
      {},
      `${this.baseApi}`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 宿主健康摘要（计数 / 轮询状态 / 管理顺序 / 管理器健康） */
  health = () => {
    return this.request<DetailResult<RuntimePluginHealthData>>(
      "get",
      {},
      {},
      `${this.baseApi}/health`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 单插件详情与扩展贡献 */
  retrieve = (id: string) => {
    return this.request<DetailResult<RuntimePluginOperationData>>(
      "get",
      {},
      {},
      `${this.baseApi}/${encodeURIComponent(id)}`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 启用运行时插件 */
  enable = (id: string) => {
    return this.request<DetailResult<RuntimePluginOperationData>>(
      "post",
      {},
      {},
      `${this.baseApi}/${encodeURIComponent(id)}/enable`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 禁用运行时插件 */
  disable = (id: string) => {
    return this.request<DetailResult<RuntimePluginOperationData>>(
      "post",
      {},
      {},
      `${this.baseApi}/${encodeURIComponent(id)}/disable`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 热重载运行时插件 */
  reload = (id: string) => {
    return this.request<DetailResult<RuntimePluginOperationData>>(
      "post",
      {},
      {},
      `${this.baseApi}/${encodeURIComponent(id)}/reload`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 查看托管包显式授权记录 */
  listGrants = (id: string) => {
    return this.request<DetailResult<RuntimePluginGrantsData>>(
      "get",
      {},
      {},
      `${this.baseApi}/${encodeURIComponent(id)}/grants`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 全量替换托管包授权（permissions 为空表示清空授权；reason 可选） */
  setGrants = (id: string, permissions: string[], reason = "") => {
    const data: Record<string, unknown> = { permissions };
    if (reason.trim()) data.reason = reason.trim();
    return this.request<DetailResult<RuntimePluginGrantsData>>(
      "put",
      {},
      data,
      `${this.baseApi}/${encodeURIComponent(id)}/grants`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 上传 .xadminpkg 安装（可选安装后启用 / 强制覆盖） */
  install = (file: File, options: RuntimePluginInstallOptions = {}) => {
    const form = new FormData();
    form.append("file", file);
    form.append("enable", options.enable ? "true" : "false");
    form.append("force", options.force ? "true" : "false");
    return http.upload<DetailResult<RuntimePluginOperationData>, FormData>(
      `${this.baseApi}/install`,
      {},
      form,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 上传 .xadminpkg 升级（保留原启用状态） */
  upgrade = (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<DetailResult<RuntimePluginOperationData>, FormData>(
      `${this.baseApi}/upgrade`,
      {},
      form,
      QUIET_REQUEST_CONFIG
    );
  };
}

export const pluginRuntimeApi = new PluginRuntimeApi("/api/xadmin/plugins");
