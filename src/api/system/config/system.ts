import { BaseApi } from "@/api/base";
import type { BaseResult, DetailResult } from "@/api/types";

/** 注册配置键条目：type 为配置值的 JSON 形态 */
export type RegisteredConfigKey = {
  key: string;
  type: "boolean" | "integer" | "number" | "string" | "array" | "object";
};

/** 插件配置 Schema 条目的值类型（与后端 settings.schema.json 同口径） */
export type PackageSettingType = RegisteredConfigKey["type"];

/** 插件配置 Schema 值约束节点（array items / object properties） */
export type PackageSettingValueSchema = {
  type: PackageSettingType;
  description?: string;
  items?: PackageSettingValueSchema;
  properties?: Record<string, PackageSettingValueSchema>;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
};

/** 插件配置 Schema 条目元数据 + 当前生效值（密钥条目 value 为出口掩码） */
export type PackageSettingEntry = {
  key: string;
  storage_key: string;
  type: PackageSettingType;
  title: string;
  description: string;
  module: string;
  secret: boolean;
  requires_restart: boolean;
  has_default: boolean;
  default: unknown;
  enum: unknown[];
  value: unknown;
  dotted_key?: string;
  items?: PackageSettingValueSchema;
  properties?: Record<string, PackageSettingValueSchema>;
  minimum?: number;
  maximum?: number;
  min_length?: number;
  max_length?: number;
  pattern?: string;
};

/** 声明了配置 Schema 的包摘要（含条目清单） */
export type PackageSettingSchema = {
  package_id: string;
  id: string;
  name: string;
  version: string;
  kind: string;
  path: string;
  registered: boolean;
  entries: PackageSettingEntry[];
  schema_error: { code: string; message: string } | null;
};

export type PackageSchemasResult = { packages: PackageSettingSchema[] };

export type PackageSettingSavePayload = {
  package_id: string;
  key: string;
  value: unknown;
};

export type PackageSettingSaved = { key: string; value: unknown };

class SystemConfigApi extends BaseApi {
  invalid = (pk: number | string) => {
    return this.request<BaseResult>(
      "post",
      {},
      {},
      `${this.baseApi}/${pk}/invalid`
    );
  };

  /** 后端注册的配置键清单（按 key 排序，与 config list 同权限）：
   *  供表单做键枚举提示，属增强能力，失败由消费方静默降级 */
  registeredKeys = () => {
    return this.request<DetailResult<{ keys: RegisteredConfigKey[] }>>(
      "get",
      {},
      {},
      `${this.baseApi}/registered-keys`
    );
  };

  /** 声明了配置 Schema 的包与条目元数据 + 当前生效值（与 config list 同权限） */
  packageSchemas = () => {
    return this.request<DetailResult<PackageSchemasResult>>(
      "get",
      {},
      {},
      `${this.baseApi}/package-schemas`
    );
  };

  /** 按包配置 Schema 保存单个配置项（返回掩码后的值） */
  savePackageSetting = (data: PackageSettingSavePayload) => {
    return this.request<DetailResult<PackageSettingSaved>>(
      "post",
      {},
      data,
      `${this.baseApi}/package-settings`
    );
  };
}

export const systemConfigApi = new SystemConfigApi("/api/system/config/system");
