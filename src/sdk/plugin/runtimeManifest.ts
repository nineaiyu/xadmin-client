import type { ExtensionDefinition } from "./extension";

/** runtime 扩展加载错误码（协议错误码 001~009） */
export const RUNTIME_EXTENSION_ERROR_CODES = {
  invalidManifest: "XADM-EXT-001",
  invalidPath: "XADM-EXT-002",
  incompatibleVersion: "XADM-EXT-003",
  checksumMismatch: "XADM-EXT-004",
  moduleLoadFailed: "XADM-EXT-005",
  invalidDefinition: "XADM-EXT-006",
  registrationConflict: "XADM-EXT-007",
  timeout: "XADM-EXT-008",
  /** 操作因扩展卸载 / 重置而失效（代次过期），结果已丢弃且未写入任何状态 */
  cancelled: "XADM-EXT-009"
} as const;

export type RuntimeExtensionErrorCode =
  (typeof RUNTIME_EXTENSION_ERROR_CODES)[keyof typeof RUNTIME_EXTENSION_ERROR_CODES];

/** 加载器内部错误：携带协议错误码，供 `loadRuntimeExtension` 转成失败结果 */
export class RuntimeExtensionError extends Error {
  readonly code: RuntimeExtensionErrorCode;

  constructor(code: RuntimeExtensionErrorCode, message: string) {
    super(message);
    this.name = "RuntimeExtensionError";
    this.code = code;
  }
}

/** runtime 扩展清单签名（Ed25519；服务端信任策略为验签权威，前端仅做结构校验） */
export interface RuntimeExtensionSignature {
  algorithm: "ed25519";
  keyId: string;
  value: string;
}

/** runtime 扩展清单（对应 `xadmin.extension.json`） */
export interface RuntimeExtensionManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  host?: string;
  sdk?: string;
  entry: string;
  styles?: string[];
  locales?: Record<string, string>;
  files?: Record<string, string>;
  signature?: RuntimeExtensionSignature;
}

/** 加载器可注入选项（测试 / 宿主按需覆盖） */
export interface RuntimeExtensionLoadOptions {
  /** 资源前缀，默认 "/api/xadmin/extensions" */
  baseUrl?: string;
  /** 拉取校验和文件的 fetch 实现（默认全局 fetch） */
  fetchImpl?: typeof fetch;
  /** 动态加载入口模块（默认 `import(url)`） */
  loadModule?: (url: string) => Promise<{ default?: unknown }>;
  /** 清单声明 files 时校验 SHA-256，默认 true */
  verifyChecksums?: boolean;
  /** 样式注入（默认创建 `<link rel="stylesheet">` 并标记扩展 id） */
  injectStyle?: (url: string, id: string) => void;
  /** 移除样式（可选的对称注入，缺省按 DOM 标记清理） */
  removeStyle?: (url: string, id: string) => void;
  /** 宿主版本，默认取构建期注入的宿主版本（见 runtimeVersion 的 DEFAULT_RUNTIME_EXTENSION_HOST_VERSION） */
  hostVersion?: string;
  /** SDK 版本，默认 `PLUGIN_SDK_VERSION` */
  sdkVersion?: string;
  /** 单阶段超时毫秒，默认 15000；runtime 词条拉取未指定时默认 5000 */
  timeoutMs?: number;
  /** 外部取消信号：中止后操作返回已取消（XADM-EXT-009）且不提交状态 */
  signal?: AbortSignal;
}

export interface RuntimeExtensionLoadResult {
  ok: boolean;
  id: string;
  version: string;
  definition?: ExtensionDefinition;
  code?: string;
  error?: string;
  /** 操作因扩展在途卸载 / 重置而取消（此时 code 为 XADM-EXT-009，未产生任何副作用） */
  cancelled?: boolean;
  /**
   * 新版本已成功提交，但随版本声明的词条注册失败（部分成功）。
   * 此时 `ok` 为 true，页面需重新加载才能回到完全一致的状态。
   */
  partial?: boolean;
}

/** 已加载 runtime 扩展条目（按 id 索引，仅保留当前生效版本） */
export interface LoadedRuntimeExtension {
  id: string;
  version: string;
  manifest: RuntimeExtensionManifest;
  definition: ExtensionDefinition;
  styleUrls: string[];
}

export const DEFAULT_RUNTIME_EXTENSION_BASE_URL = "/api/xadmin/extensions";
export const RUNTIME_EXTENSION_ID_PATTERN = /^[a-z][a-z0-9_-]*$/;
export const RUNTIME_EXTENSION_VERSION_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const SHA256_PATTERN = /^[0-9a-fA-F]{64}$/;
const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const PATH_SCHEME_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const URL_RESOLUTION_ORIGIN = "https://xadmin.invalid";

/** 清单允许的字段白名单（严格拒绝未知字段） */
const MANIFEST_FIELDS = new Set([
  "schemaVersion",
  "id",
  "name",
  "version",
  "host",
  "sdk",
  "entry",
  "styles",
  "locales",
  "files",
  "signature"
]);

/** 签名对象允许的字段白名单（严格拒绝未知字段） */
const SIGNATURE_FIELDS = new Set(["algorithm", "keyId", "value"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidManifest(message: string): never {
  throw new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
    `扩展清单不合法：${message}`
  );
}

function invalidPath(message: string): never {
  throw new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.invalidPath,
    `扩展资源路径不合法：${message}`
  );
}

/**
 * 安全相对路径：非空、无前后空白、不以 `/` 开头、无反斜杠、无 `//`、
 * 无 URL scheme、无查询 / 片段 / 控制字符，且路径段不含 `.` / `..`。
 * （百分号编码的穿越由 URL 前缀校验兜底拦截。）
 */
export function isSafeRuntimeExtensionPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value !== value.trim()) return false;
  if (value.startsWith("/") || value.includes("\\")) return false;
  if (value.includes("//")) return false;
  if (PATH_SCHEME_PATTERN.test(value)) return false;
  if (/[?#\u0000-\u001f\u007f]/.test(value)) return false;
  return value.split("/").every(seg => seg !== "." && seg !== "..");
}

function readRequiredPath(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    invalidManifest(`${field} 必须是非空字符串`);
  }
  if (!isSafeRuntimeExtensionPath(value)) invalidPath(field);
  return value;
}

function readOptionalRange(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") invalidManifest(`${field} 必须是字符串`);
  return value;
}

function readStyles(value: unknown): readonly string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) invalidManifest("styles 必须是数组");
  const styles = value.map((item, index) => {
    if (typeof item !== "string" || item.length === 0) {
      invalidManifest(`styles[${index}] 必须是非空字符串`);
    }
    if (!isSafeRuntimeExtensionPath(item)) invalidPath(`styles[${index}]`);
    return item;
  });
  return Object.freeze(styles);
}

function readLocales(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalidManifest("locales 必须是对象");
  const entries = Object.entries(value).map(([locale, relPath]) => {
    if (locale.trim() === "") invalidManifest("locales 键不能为空");
    if (typeof relPath !== "string" || relPath.length === 0) {
      invalidManifest(`locales.${locale} 必须是非空字符串`);
    }
    if (!isSafeRuntimeExtensionPath(relPath)) invalidPath(`locales.${locale}`);
    return [locale, relPath] as const;
  });
  return Object.freeze(Object.fromEntries(entries));
}

function readFiles(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalidManifest("files 必须是对象");
  const entries = Object.entries(value).map(([relPath, digest]) => {
    if (!isSafeRuntimeExtensionPath(relPath)) invalidPath(`files.${relPath}`);
    if (typeof digest !== "string" || !SHA256_PATTERN.test(digest)) {
      invalidManifest(`files.${relPath} 必须是 64 位十六进制 sha256`);
    }
    return [relPath, digest.toLowerCase()] as const;
  });
  return Object.freeze(Object.fromEntries(entries));
}

function readSignature(
  value: unknown
): Readonly<RuntimeExtensionSignature> | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) invalidManifest("signature 必须是对象");
  for (const key of Object.keys(value)) {
    if (!SIGNATURE_FIELDS.has(key)) {
      invalidManifest(`signature 包含未知字段 ${key}`);
    }
  }
  if (value.algorithm !== "ed25519") {
    invalidManifest("signature.algorithm 必须为 ed25519");
  }
  if (typeof value.keyId !== "string" || value.keyId.trim() === "") {
    invalidManifest("signature.keyId 必须是非空字符串");
  }
  if (
    typeof value.value !== "string" ||
    value.value.length === 0 ||
    !BASE64_PATTERN.test(value.value)
  ) {
    invalidManifest("signature.value 必须是合法 base64 字符串");
  }
  return Object.freeze({
    algorithm: "ed25519" as const,
    keyId: value.keyId,
    value: value.value
  });
}

function validateManifestFields(row: Record<string, unknown>): void {
  for (const key of Object.keys(row)) {
    if (!MANIFEST_FIELDS.has(key)) invalidManifest(`包含未知字段 ${key}`);
  }
  if (row.schemaVersion !== 1) invalidManifest("schemaVersion 必须为 1");
  if (
    typeof row.id !== "string" ||
    !RUNTIME_EXTENSION_ID_PATTERN.test(row.id)
  ) {
    invalidManifest(`id 不合法：${String(row.id)}`);
  }
  if (typeof row.name !== "string" || row.name.trim() === "") {
    invalidManifest("name 不能为空");
  }
  if (
    typeof row.version !== "string" ||
    !RUNTIME_EXTENSION_VERSION_PATTERN.test(row.version)
  ) {
    invalidManifest(`version 不合法：${String(row.version)}`);
  }
}

/**
 * 解析并校验 runtime 扩展清单，返回深度冻结副本。
 * 字段 / 结构非法抛 `XADM-EXT-001`；路径越界 / 不安全抛 `XADM-EXT-002`。
 */
export function parseRuntimeExtensionManifest(
  raw: unknown
): RuntimeExtensionManifest {
  if (!isRecord(raw)) invalidManifest("清单必须是对象");
  validateManifestFields(raw);
  const host = readOptionalRange(raw.host, "host");
  const sdk = readOptionalRange(raw.sdk, "sdk");
  const entry = readRequiredPath(raw.entry, "entry");
  const styles = readStyles(raw.styles);
  const locales = readLocales(raw.locales);
  const files = readFiles(raw.files);
  const signature = readSignature(raw.signature);
  const manifest: RuntimeExtensionManifest = {
    schemaVersion: 1,
    id: raw.id as string,
    name: raw.name as string,
    version: raw.version as string,
    entry
  };
  if (host !== undefined) manifest.host = host;
  if (sdk !== undefined) manifest.sdk = sdk;
  if (styles !== undefined) manifest.styles = styles as string[];
  if (locales !== undefined)
    manifest.locales = locales as Record<string, string>;
  if (files !== undefined) manifest.files = files as Record<string, string>;
  if (signature !== undefined) manifest.signature = signature;
  return Object.freeze(manifest);
}

/** 规范化资源前缀：去尾部 `/`，拒绝查询串 / 片段 / 反斜杠 / `..` / 协议相对 URL */
export function normalizeRuntimeExtensionBaseUrl(
  baseUrl: string = DEFAULT_RUNTIME_EXTENSION_BASE_URL
): string {
  if (typeof baseUrl !== "string") invalidPath("baseUrl 必须是字符串");
  const trimmed = baseUrl.trim();
  if (trimmed === "" || trimmed.startsWith("//") || trimmed.includes("\\")) {
    invalidPath(`baseUrl ${JSON.stringify(baseUrl)}`);
  }
  if (trimmed.includes("?") || trimmed.includes("#")) {
    invalidPath(`baseUrl ${JSON.stringify(baseUrl)}`);
  }
  const stripped = trimmed.replace(/\/+$/, "");
  if (stripped.split("/").some(seg => seg === "." || seg === "..")) {
    invalidPath(`baseUrl ${JSON.stringify(baseUrl)}`);
  }
  const parsed = new URL(stripped || "/", URL_RESOLUTION_ORIGIN);
  if (PATH_SCHEME_PATTERN.test(trimmed)) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      invalidPath(`baseUrl ${JSON.stringify(baseUrl)}`);
    }
  }
  return stripped;
}

/**
 * 列出清单声明会被宿主加载（入口 / 样式 / 词条）但 `files` 未提供 SHA-256 的资产路径。
 *
 * 默认严格模式下，加载器要求 `files` 覆盖全部会被拉取的资产：缺失任何一项即拒绝加载，
 * 避免「不带 files 就跳过完整性校验」。返回空数组表示声明资产均有对应校验和。
 */
export function findUnhashedRuntimeExtensionAssets(
  manifest: RuntimeExtensionManifest
): string[] {
  const files = manifest.files ?? {};
  const assets = new Set<string>([manifest.entry]);
  for (const style of manifest.styles ?? []) assets.add(style);
  for (const localePath of Object.values(manifest.locales ?? {})) {
    assets.add(localePath);
  }
  return [...assets].filter(
    asset => !Object.prototype.hasOwnProperty.call(files, asset)
  );
}

/**
 * 生成「清单缺少文件校验和」错误；全部资产均有 SHA-256 时返回 null。
 * files 虽为可选字段（历史扩展兼容），但校验和缺失时 loader 拒绝加载。
 */
export function runtimeExtensionChecksumCoverageError(
  manifest: RuntimeExtensionManifest
): RuntimeExtensionError | null {
  const unhashedAssets = findUnhashedRuntimeExtensionAssets(manifest);
  if (unhashedAssets.length === 0) return null;
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch,
    `扩展清单缺少文件校验和（files 必须覆盖 entry / styles / locales 全部资产）：${unhashedAssets.join("、")}`
  );
}

/**
 * 给资产 URL 追加内容哈希查询串（`?v=<sha256 前 16 位>`），仅当清单为该文件提供了 SHA-256。
 *
 * 浏览器模块映射按完整 URL 缓存模块实例，宿主资产又是一年 immutable 缓存：URL 不变时
 * 同版本重发的内容既不会被重新求值也拿不到新文件。入口 / 样式 / 词条 / 资产 URL 均按
 * 清单对应文件哈希追加后，内容变化即哈希变化即 URL 变化；清单未提供哈希时原样返回
 * （该路径下同版本内容更新不会被感知，需升版本）。
 */
export function withRuntimeExtensionContentHash(
  url: string,
  digest: string | undefined
): string {
  if (typeof digest !== "string") return url;
  const hash = digest.trim().toLowerCase();
  if (!/^[0-9a-f]{16,}$/.test(hash)) return url;
  return `${url}?v=${hash.slice(0, 16)}`;
}

/**
 * 构造并校验资源 URL：`${baseUrl}/${id}/${version}/${relativePath}`，
 * 规范化解析后必须仍位于该前缀下（防百分号编码穿越与跨域）。
 */
export function resolveRuntimeExtensionAssetUrl(
  baseUrl: string,
  id: string,
  version: string,
  relativePath: string
): string {
  if (!RUNTIME_EXTENSION_ID_PATTERN.test(id)) invalidPath(`id=${id}`);
  if (!RUNTIME_EXTENSION_VERSION_PATTERN.test(version)) {
    invalidPath(`version=${version}`);
  }
  if (!isSafeRuntimeExtensionPath(relativePath)) invalidPath(relativePath);
  const base = normalizeRuntimeExtensionBaseUrl(baseUrl);
  const raw = `${base}/${id}/${version}/${relativePath}`;
  const prefix = new URL(`${base}/${id}/${version}/`, URL_RESOLUTION_ORIGIN);
  const resolved = new URL(raw, URL_RESOLUTION_ORIGIN);
  const underPrefix =
    resolved.origin === prefix.origin &&
    resolved.pathname.startsWith(prefix.pathname) &&
    resolved.search === "" &&
    resolved.hash === "";
  if (!underPrefix) invalidPath(raw);
  return raw;
}
