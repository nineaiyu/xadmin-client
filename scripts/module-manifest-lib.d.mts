// 模块清单解析库类型声明（对应 module-manifest-lib.mjs，供构建脚本 TS 引用）

export type ModuleLevel = "core" | "standard" | "optional";
export type OwnershipKind = "views" | "api";

export interface ModuleManifestEntry {
  id: string;
  level: ModuleLevel;
  depends: string[];
}

export interface ModuleOwnership {
  views: Record<string, string[]>;
  api: Record<string, string[]>;
  i18n: Record<string, string[]>;
}

export interface ModulePackageEntry {
  /** 官方包装配等级（core / optional / xadmin-apps / demo-seed / manual） */
  assembly: string;
  /** 该包拥有的模块 id 数组（无前端模块为空数组） */
  modules: string[];
}

export interface ModuleManifest {
  schemaVersion: number;
  /** 官方包归属映射（兼容旧清单可缺省；生成物恒带 packages） */
  packages?: Record<string, ModulePackageEntry>;
  modules: ModuleManifestEntry[];
  ownership: ModuleOwnership;
}

export interface ManifestValidation {
  ok: boolean;
  errors: string[];
}

export interface ManifestValidationOptions {
  /** 仓库根目录，默认客户端仓库根 */
  rootDir?: string;
  /** 是否按磁盘文件核对 glob 命中、归属重叠与模块语言包，默认 true */
  checkFiles?: boolean;
}

export interface ModuleLocaleFiles {
  dir: string;
  zh: string | null;
  en: string | null;
  exists: boolean;
}

export interface ModuleLocaleFileRow {
  module: string;
  lang: "zh" | "en";
  rel: string;
  path: string;
  absPath: string;
}

export interface OfficialModulesValidation {
  skipped: boolean;
  reason: string;
  errors: string[];
  moduleCount: number;
  packageCount: number;
  sources: string[];
}

export interface OfficialModulesOptions {
  rootDir?: string;
  serverDir?: string;
  env?: Record<string, string | undefined>;
}

export interface OfficialManifestBuildResult {
  skipped: boolean;
  reason: string;
  errors: string[];
  manifest: ModuleManifest | null;
  packageCount: number;
  moduleCount: number;
  sources: string[];
}

export interface ModuleManifestWriteResult {
  ok: boolean;
  skipped: boolean;
  reason: string;
  errors: string[];
  manifest: ModuleManifest | null;
  target?: string;
  moduleCount: number;
  sources: string[];
}

export interface ModuleResolution {
  preset: string;
  enabled: string[];
  disabled: string[];
  /** 非致命告警（如无前端模块归属的官方包被 VITE_PACKAGE_DISABLE 停用）；resolveEnabledModules 恒返回 */
  warnings?: string[];
}

export interface OwnedFile {
  /** 相对 src/views 或 src/api 的路径 */
  rel: string;
  /** 展示路径（形如 /src/views/chat/index.vue） */
  path: string;
  /** 磁盘绝对路径 */
  absPath: string;
  /** 归属模块 id */
  module: string;
}

export const DEFAULT_ROOT: string;
export const PRESETS: readonly string[];

export function listSourceFiles(rootDir: string, kind: OwnershipKind): string[];
export function globToRegExp(pattern: string): RegExp;
export function matchGlob(relPath: string, pattern: string): boolean;
export function loadManifest(rootDir?: string): ModuleManifest;
export function validateManifest(
  manifest: ModuleManifest,
  options?: ManifestValidationOptions
): ManifestValidation;
export function resolveEnabledModules(
  env?: Record<string, string | undefined>,
  manifest?: ModuleManifest
): ModuleResolution;
export function ownerOfFile(
  kind: OwnershipKind,
  relPath: string,
  manifest: ModuleManifest
): string | null;
export function listOwnedFiles(
  manifest: ModuleManifest,
  rootDir?: string,
  kind?: OwnershipKind
): OwnedFile[];
export function collectDisabledFiles(
  manifest: ModuleManifest,
  rootDir: string,
  enabledIds: Iterable<string>
): OwnedFile[];
export function findModuleLocaleFiles(
  rootDir: string,
  moduleId: string
): ModuleLocaleFiles;
export function listModuleLocaleFiles(
  manifest: ModuleManifest,
  rootDir?: string
): ModuleLocaleFileRow[];
export function validateOfficialModules(
  manifest: ModuleManifest,
  options?: OfficialModulesOptions
): OfficialModulesValidation;
export function validateOfficialModulesAt(
  manifest: ModuleManifest,
  serverDir: string
): OfficialModulesValidation;
export function resolveOfficialServerDir(
  rootDir?: string,
  options?: { serverDir?: string; env?: Record<string, string | undefined> }
): string;
export function buildModuleManifestFromOfficialAt(
  serverDir: string
): OfficialManifestBuildResult;
export function writeModuleManifestFromOfficial(options?: {
  rootDir?: string;
  serverDir?: string;
  env?: Record<string, string | undefined>;
}): Promise<ModuleManifestWriteResult>;
