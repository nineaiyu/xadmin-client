import type { PackageSettingEntry } from "@/api/system/config/system";

/**
 * 插件配置 Schema 的纯逻辑（类型 → 控件 / 初始草稿 / 保存前序列化校验）：
 * 抽离为纯函数便于单测，组件只负责渲染与请求。
 */

export type PackageControlKind =
  "switch" | "number" | "select" | "secret" | "json" | "text";

export type PackageDraftError =
  | "invalidJson"
  | "jsonArrayRequired"
  | "jsonObjectRequired"
  | "numberRequired"
  | "integerRequired";

export type PackageDraftResult =
  { ok: true; value: unknown } | { ok: false; error: PackageDraftError };

/**
 * 条目类型 → 输入控件：array/object 优先走 JSON 文本域（含带掩码字段的密钥数组，
 * 回传掩码字段由服务端还原原值）；其余密钥走密码框，枚举走下拉。
 */
export function packageControlKind(
  entry: PackageSettingEntry
): PackageControlKind {
  if (entry.type === "array" || entry.type === "object") return "json";
  if (entry.secret) return "secret";
  if (Array.isArray(entry.enum) && entry.enum.length > 0) return "select";
  if (entry.type === "boolean") return "switch";
  if (entry.type === "integer" || entry.type === "number") return "number";
  return "text";
}

/** 密钥条目是否已配置（服务端只下发掩码，非空即视为已配置） */
export function isSecretConfigured(entry: PackageSettingEntry): boolean {
  if (!entry.secret) return false;
  const value = entry.value;
  if (value == null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

/** JSON 值格式化（用于 textarea 初始草稿与默认值提示） */
export function stringifyPackageValue(value: unknown): string {
  try {
    return JSON.stringify(value ?? null, null, 2);
  } catch {
    return "";
  }
}

/** 条目初始草稿：密钥输入框留空（placeholder 提示已配置），其余取当前生效值 */
export function createPackageDraft(entry: PackageSettingEntry): unknown {
  const kind = packageControlKind(entry);
  const current =
    entry.value ?? (entry.has_default ? entry.default : undefined);
  if (kind === "secret") return "";
  if (kind === "json") {
    const fallback = entry.type === "array" ? [] : {};
    return stringifyPackageValue(current ?? fallback);
  }
  if (kind === "switch") return Boolean(current);
  if (kind === "number") {
    const numeric = typeof current === "number" ? current : Number(current);
    return Number.isFinite(numeric) ? numeric : undefined;
  }
  if (kind === "select") return current;
  return current == null ? "" : String(current);
}

/** 保存前序列化与本地校验：JSON 文本域必须可解析且形态匹配，数值必须合法 */
export function serializePackageDraft(
  entry: PackageSettingEntry,
  draft: unknown
): PackageDraftResult {
  const kind = packageControlKind(entry);
  if (kind === "secret") {
    const text =
      typeof draft === "string" ? draft : draft == null ? "" : String(draft);
    // 留空 = 不修改：回传服务端下发的掩码/当前值，由后端按掩码语义保留原值
    return { ok: true, value: text === "" ? (entry.value ?? "") : text };
  }
  if (kind === "json") {
    const text =
      typeof draft === "string" ? draft.trim() : stringifyPackageValue(draft);
    if (!text) return { ok: true, value: entry.type === "array" ? [] : {} };
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "invalidJson" };
    }
    if (entry.type === "array") {
      return Array.isArray(parsed)
        ? { ok: true, value: parsed }
        : { ok: false, error: "jsonArrayRequired" };
    }
    const isObject =
      parsed !== null && typeof parsed === "object" && !Array.isArray(parsed);
    return isObject
      ? { ok: true, value: parsed }
      : { ok: false, error: "jsonObjectRequired" };
  }
  if (kind === "switch") return { ok: true, value: Boolean(draft) };
  if (kind === "number") {
    if (typeof draft !== "number" || !Number.isFinite(draft)) {
      return { ok: false, error: "numberRequired" };
    }
    if (entry.type === "integer" && !Number.isInteger(draft)) {
      return { ok: false, error: "integerRequired" };
    }
    return { ok: true, value: draft };
  }
  if (kind === "select") return { ok: true, value: draft };
  return { ok: true, value: draft == null ? "" : String(draft) };
}

/** 默认值提示文案（对象/数组走紧凑 JSON，空串显式展示为 ""） */
export function formatPackageDefault(entry: PackageSettingEntry): string {
  if (!entry.has_default) return "";
  const value = entry.default;
  if (value == null) return "null";
  if (typeof value === "string") return value === "" ? '""' : value;
  if (typeof value === "boolean" || typeof value === "number") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/** 条目展示名：优先 Schema title，缺省回退 key */
export function packageEntryLabel(entry: PackageSettingEntry): string {
  return entry.title?.trim() || entry.key;
}
