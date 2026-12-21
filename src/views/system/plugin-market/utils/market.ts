import { isSuccess, type DetailResult } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import type {
  MarketCatalogItem,
  MarketPluginDetail,
  MarketPluginVersion,
  MarketSourceConfig,
  MarketSourceItem,
  MarketSourceWritePayload,
  PluginMarketOrigin,
  PluginMarketProblem
} from "@/api/system/pluginMarket";

/** 安装态徽标映射：内置只读 / 可更新 / 已安装 / 未安装 */
export type MarketInstalledState =
  "builtin" | "updatable" | "installed" | "none";

/** 请求失败的可展示信息（detail + problems 列表） */
export type MarketFailure = {
  detail: string;
  problems: PluginMarketProblem[];
};

/** 统一请求结果（200 + 业务码失败 / 异常 / 非 2xx 均收敛为 ok=false） */
export type MarketOutcome<T> =
  { ok: true; data: T } | ({ ok: false } & MarketFailure);

/** 权限清单差集结果（全部声明权限 + 已授权 + 未授权） */
export type PermissionDiff = {
  all: string[];
  granted: string[];
  missing: string[];
};

/** 插件源表单状态（index / github 共用，按 sourceType 切换字段） */
export type MarketSourceFormState = {
  name: string;
  sourceType: "index" | "github";
  url: string;
  repo: string;
  assetPattern: string;
  includePrereleases: boolean;
  maxReleases: number;
  tokenSettingKey: string;
  allowPrivateNetwork: boolean;
  allowedHosts: string;
  enabled: boolean;
  priority: number;
};

/** 插件源表单字段 */
export type MarketSourceFormField =
  | "name"
  | "url"
  | "repo"
  | "assetPattern"
  | "maxReleases"
  | "allowedHosts"
  | "priority";

/** 插件源校验错误码（组件内映射为静态词条） */
export type MarketSourceErrorCode =
  | "required"
  | "urlInvalid"
  | "repoInvalid"
  | "patternInvalid"
  | "maxReleasesInvalid"
  | "hostsInvalid"
  | "priorityInvalid";

export type MarketSourceErrors = Partial<
  Record<MarketSourceFormField, MarketSourceErrorCode>
>;

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const HOST_RE =
  /^(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?)(?::\d{1,5})?$/;

/** 名称首字母占位（中文取首字，英文转大写） */
export function initialOf(name: string): string {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return "?";
  return trimmed.charAt(0).toUpperCase();
}

/** 汇总目录条目分类（去重 + 排序） */
export function collectCategories(
  items: Pick<MarketCatalogItem, "categories">[]
): string[] {
  const set = new Set<string>();
  for (const item of items) {
    for (const category of item.categories ?? []) {
      const value = String(category ?? "").trim();
      if (value) set.add(value);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b));
}

/** 安装态映射：官方内置包只读优先，其次可更新 / 已安装 / 未安装 */
export function installedStateOf(item: {
  origin?: PluginMarketOrigin | null;
  installed_version?: string | null;
  updatable?: boolean;
}): MarketInstalledState {
  if (item.origin === "builtin") return "builtin";
  if (item.updatable) return "updatable";
  if (item.installed_version) return "installed";
  return "none";
}

function timestampOf(value: string | null | undefined): number {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isNaN(time) ? 0 : time;
}

function latestVersionOf(rows: MarketPluginVersion[]): MarketPluginVersion {
  return rows.reduce(
    (best, row) =>
      timestampOf(row.published_at) > timestampOf(best.published_at)
        ? row
        : best,
    rows[0]
  );
}

/** 默认版本：优先最新的兼容且未弃用版本，其次最新兼容版本，最后回退第一个版本 */
export function pickDefaultVersion(
  versions: MarketPluginVersion[]
): MarketPluginVersion | null {
  if (!versions.length) return null;
  const compatibleActive = versions.filter(
    version => version.compatible && !version.deprecated
  );
  if (compatibleActive.length) return latestVersionOf(compatibleActive);
  const compatible = versions.filter(version => version.compatible);
  if (compatible.length) return latestVersionOf(compatible);
  return latestVersionOf(versions);
}

/** 权限清单去重并对比已授权清单 */
export function permissionDiff(
  permissions: string[] | undefined,
  granted: string[] | undefined
): PermissionDiff {
  const grantedSet = new Set(granted ?? []);
  const all = [...new Set(permissions ?? [])];
  return {
    all,
    granted: all.filter(item => grantedSet.has(item)),
    missing: all.filter(item => !grantedSet.has(item))
  };
}

/** 字节数可读化（B / KB / MB） */
export function formatBytes(size: number | null | undefined): string {
  if (size == null || !Number.isFinite(size) || size < 0) return "-";
  if (size < 1024) return `${Math.round(size)} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

/** 摘要短写（默认前 16 位，悬停可看完整值） */
export function shortDigest(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  if (!text) return "-";
  return text.length <= 16 ? text : `${text.slice(0, 16)}…`;
}

/** 时间展示（解析失败时保留原串） */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (num: number) => String(num).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function isProblem(value: unknown): value is PluginMarketProblem {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.code === "string" && typeof record.message === "string";
}

/** 从响应 / 异常对象提取 problems 列表 */
export function problemsOf(source: unknown): PluginMarketProblem[] {
  if (!source || typeof source !== "object") return [];
  const data = (source as { data?: unknown }).data;
  if (!data || typeof data !== "object") return [];
  const raw = (data as { problems?: unknown }).problems;
  return Array.isArray(raw) ? raw.filter(isProblem) : [];
}

/** 从响应 / 异常对象提取可读 detail（detail / error） */
export function detailOf(source: unknown, fallback: string): string {
  if (source && typeof source === "object") {
    const record = source as {
      detail?: unknown;
      error?: unknown;
      data?: unknown;
    };
    for (const candidate of [record.detail, record.error]) {
      if (typeof candidate === "string" && candidate.trim()) return candidate;
    }
    if (record.data && typeof record.data === "object") {
      const inner = record.data as { detail?: unknown; error?: unknown };
      for (const candidate of [inner.detail, inner.error]) {
        if (typeof candidate === "string" && candidate.trim()) return candidate;
      }
    }
  }
  return fallback;
}

/** 合并去重问题条目（保留首次出现顺序） */
export function mergeMarketProblems(
  ...groups: Array<PluginMarketProblem[] | undefined>
): PluginMarketProblem[] {
  const seen = new Set<string>();
  return groups
    .flatMap(group => group ?? [])
    .filter(item => {
      const key = `${item.code}|${item.package ?? ""}|${item.path ?? ""}|${item.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** 统一把「200 + 业务码 / data.ok=false」与「异常 / 非 2xx」收敛为可展示的失败结果 */
export async function invokeMarket<T>(
  call: () => Promise<DetailResult<T>>,
  fallback: string
): Promise<MarketOutcome<T>> {
  try {
    const res = await call();
    if (isSuccess(res) && res.data != null) {
      if (
        typeof res.data === "object" &&
        (res.data as { ok?: unknown }).ok === false
      ) {
        return {
          ok: false,
          detail: detailOf(res, fallback),
          problems: problemsOf(res)
        };
      }
      return { ok: true, data: res.data };
    }
    return {
      ok: false,
      detail: detailOf(res, fallback),
      problems: problemsOf(res)
    };
  } catch (error) {
    const normalized = normalizeError(error);
    return {
      ok: false,
      detail: normalized.detail || fallback,
      problems: problemsOf(error)
    };
  }
}

/** 插件源表单默认值（新建态） */
export function emptySourceForm(): MarketSourceFormState {
  return {
    name: "",
    sourceType: "index",
    url: "",
    repo: "",
    assetPattern: "*.xadminpkg",
    includePrereleases: false,
    maxReleases: 20,
    tokenSettingKey: "",
    allowPrivateNetwork: false,
    allowedHosts: "",
    enabled: true,
    priority: 100
  };
}

/** 已保存源 → 表单状态 */
export function sourceToForm(
  source?: MarketSourceItem | null
): MarketSourceFormState {
  if (!source) return emptySourceForm();
  const config = source.config ?? {};
  return {
    name: source.name,
    sourceType: source.source_type,
    url: source.url || "",
    repo: config.repo ?? "",
    assetPattern: config.asset_pattern || "*.xadminpkg",
    includePrereleases: Boolean(config.include_prereleases),
    maxReleases: config.max_releases ?? 20,
    tokenSettingKey: config.token_setting_key ?? "",
    allowPrivateNetwork: Boolean(source.allow_private_network),
    allowedHosts: (config.allowed_hosts ?? []).join(", "),
    enabled: Boolean(source.enabled),
    priority: source.priority ?? 100
  };
}

/** 允许的下载主机文本（逗号 / 换行 / 空白分隔）→ 去重数组 */
export function parseAllowedHosts(value: string): string[] {
  return [
    ...new Set(
      String(value ?? "")
        .split(/[\s,]+/)
        .map(item => item.trim())
        .filter(Boolean)
    )
  ];
}

function isValidIndexUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (url.username || url.password) return false;
    return Boolean(url.hostname);
  } catch {
    return false;
  }
}

function isValidAssetPattern(value: string): boolean {
  return !/\s/.test(value) && value.includes(".xadminpkg");
}

/** 校验插件源表单（返回字段 → 错误码，空对象表示通过） */
export function validateSourceForm(
  form: MarketSourceFormState
): MarketSourceErrors {
  const errors: MarketSourceErrors = {};
  if (!form.name.trim()) errors.name = "required";
  if (form.sourceType === "index") {
    const url = form.url.trim();
    if (!url) errors.url = "required";
    else if (!isValidIndexUrl(url)) errors.url = "urlInvalid";
    const hosts = parseAllowedHosts(form.allowedHosts);
    if (hosts.some(host => !HOST_RE.test(host))) {
      errors.allowedHosts = "hostsInvalid";
    }
  } else {
    const repo = form.repo.trim();
    if (!repo) errors.repo = "required";
    else if (!REPO_RE.test(repo)) errors.repo = "repoInvalid";
    const pattern = form.assetPattern.trim();
    if (!pattern) errors.assetPattern = "required";
    else if (!isValidAssetPattern(pattern)) {
      errors.assetPattern = "patternInvalid";
    }
    if (
      !Number.isInteger(form.maxReleases) ||
      form.maxReleases < 1 ||
      form.maxReleases > 50
    ) {
      errors.maxReleases = "maxReleasesInvalid";
    }
  }
  if (
    !Number.isInteger(form.priority) ||
    form.priority < 0 ||
    form.priority > 9999
  ) {
    errors.priority = "priorityInvalid";
  }
  return errors;
}

/** 表单 → 后端写请求体（按源类型裁剪字段） */
export function serializeSourceForm(
  form: MarketSourceFormState
): MarketSourceWritePayload {
  const base: MarketSourceWritePayload = {
    name: form.name.trim(),
    source_type: form.sourceType,
    enabled: form.enabled,
    priority: form.priority
  };
  const tokenKey = form.tokenSettingKey.trim();
  if (form.sourceType === "index") {
    const config: MarketSourceConfig = {
      allowed_hosts: parseAllowedHosts(form.allowedHosts)
    };
    if (tokenKey) config.token_setting_key = tokenKey;
    return {
      ...base,
      url: form.url.trim(),
      allow_private_network: form.allowPrivateNetwork,
      config
    };
  }
  const config: MarketSourceConfig = {
    repo: form.repo.trim(),
    asset_pattern: form.assetPattern.trim(),
    include_prereleases: form.includePrereleases,
    max_releases: form.maxReleases
  };
  if (tokenKey) config.token_setting_key = tokenKey;
  return { ...base, config };
}

/** 官方源仅允许切换启用状态 */
export function serializeOfficialToggle(
  enabled: boolean
): MarketSourceWritePayload {
  return { enabled };
}

/** 详情 → 安装态映射（复用目录条目的徽标口径） */
export function detailInstalledState(
  detail: Pick<MarketPluginDetail, "origin" | "installed" | "updatable">
): MarketInstalledState {
  return installedStateOf({
    origin: detail.origin,
    installed_version: detail.installed?.version ?? null,
    updatable: detail.updatable
  });
}
