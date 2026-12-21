import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import {
  listModuleLocaleFiles,
  type ModuleLocaleFileRow,
  type ModuleManifest
} from "../scripts/module-manifest-lib.mjs";

/** 单个已启用模块的语言包加载映射 */
export interface ModuleLocaleEntry {
  module: string;
  zh: string;
  en: string;
}

/** 单个源码扩展的语言包加载映射（zh-CN / en 成对，命名空间用于启动期冲突占位） */
export interface ExtensionLocaleEntry {
  extension: string;
  zh: string;
  en: string;
  namespaces: string[];
}

/** 收集启用模块的语言包加载入口（禁用模块不进入虚拟模块与产物） */
export function collectEnabledModuleLocaleEntries(
  rootDir: string,
  manifest: ModuleManifest,
  enabled: Set<string>
): ModuleLocaleEntry[] {
  const rows = listModuleLocaleFiles(manifest, rootDir);
  const byModule = new Map<
    string,
    { zh?: ModuleLocaleFileRow; en?: ModuleLocaleFileRow }
  >();
  for (const row of rows) {
    if (!enabled.has(row.module)) continue;
    const entry = byModule.get(row.module) ?? {};
    if (row.lang === "zh") entry.zh = row;
    else entry.en = row;
    byModule.set(row.module, entry);
  }
  return [...byModule.entries()]
    .filter(([, entry]) => entry.zh && entry.en)
    .map(([module, entry]) => ({
      module,
      zh: entry.zh!.path,
      en: entry.en!.path
    }))
    .sort((a, b) => a.module.localeCompare(b.module));
}

/** 生成模块语言包虚拟模块源码（仅包含当前启用模块的 zh/en 懒加载入口） */
export function renderModuleLocaleLoaderCode(
  entries: ModuleLocaleEntry[]
): string {
  const lines = [
    "// 由模块裁剪 Vite 插件生成：仅包含当前启用模块的语言包入口",
    "export const moduleLocaleLoaders = {"
  ];
  for (const entry of entries) {
    lines.push(
      `  ${JSON.stringify(entry.module)}: {`,
      `    zh: () => import(${JSON.stringify(entry.zh)}),`,
      `    en: () => import(${JSON.stringify(entry.en)})`,
      `  },`
    );
  }
  lines.push("};", "export const moduleLocaleIds = [");
  for (const entry of entries) lines.push(`  ${JSON.stringify(entry.module)},`);
  lines.push("];", "export default moduleLocaleLoaders;", "");
  return lines.join("\n");
}

function findLocaleAsset(localeDir: string, base: string): string | null {
  for (const ext of [".yaml", ".yml"]) {
    const file = path.join(localeDir, `${base}${ext}`);
    if (existsSync(file)) return file;
  }
  return null;
}

function topLevelNamespaces(file: string | null): string[] {
  if (!file) return [];
  try {
    const parsed: unknown = parseYaml(readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [];
    }
    return Object.keys(parsed as Record<string, unknown>);
  } catch {
    // 语法错误由 check:i18n 负责 fail-fast；构建期仅跳过命名空间解析，运行期合并仍会校验
    return [];
  }
}

/**
 * 收集 `src/extensions/<ext>/locales/{zh-CN,en}.{yaml,yml}` 语言包入口。
 * 扩展目录始终保留（不参与模块裁剪），按扩展 id 生成独立的动态 import 映射。
 */
export function collectExtensionLocaleEntries(
  rootDir: string
): ExtensionLocaleEntry[] {
  const extensionsDir = path.join(rootDir, "src", "extensions");
  if (!existsSync(extensionsDir)) return [];
  const entries: ExtensionLocaleEntry[] = [];
  for (const entry of readdirSync(extensionsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const localeDir = path.join(extensionsDir, entry.name, "locales");
    if (!existsSync(localeDir)) continue;
    const zhFile = findLocaleAsset(localeDir, "zh-CN");
    const enFile = findLocaleAsset(localeDir, "en");
    if (!zhFile || !enFile) continue;
    const namespaces = [
      ...new Set([...topLevelNamespaces(zhFile), ...topLevelNamespaces(enFile)])
    ].sort();
    entries.push({
      extension: entry.name,
      zh: `/src/extensions/${entry.name}/locales/${path.basename(zhFile)}`,
      en: `/src/extensions/${entry.name}/locales/${path.basename(enFile)}`,
      namespaces
    });
  }
  return entries.sort((a, b) => a.extension.localeCompare(b.extension));
}

/** 生成扩展语言包虚拟模块片段（按扩展懒加载，不进首屏静态闭包） */
export function renderExtensionLocaleLoaderCode(
  entries: ExtensionLocaleEntry[]
): string {
  const lines = [
    "// 由模块裁剪 Vite 插件生成：扩展语言包按扩展懒加载入口",
    "export const extensionLocaleLoaders = {"
  ];
  for (const entry of entries) {
    lines.push(
      `  ${JSON.stringify(entry.extension)}: {`,
      `    zh: () => import(${JSON.stringify(entry.zh)}),`,
      `    en: () => import(${JSON.stringify(entry.en)})`,
      `  },`
    );
  }
  lines.push("};", "export const extensionLocaleNamespaces = {");
  for (const entry of entries) {
    lines.push(
      `  ${JSON.stringify(entry.extension)}: ${JSON.stringify(entry.namespaces)},`
    );
  }
  lines.push("};", "export const extensionLocaleIds = [");
  for (const entry of entries) {
    lines.push(`  ${JSON.stringify(entry.extension)},`);
  }
  lines.push("];", "");
  return lines.join("\n");
}

/** 从仓库内扩展文件路径（/src/extensions/<ext>/... 或 src/extensions/<ext>/...）提取扩展 id */
export function extensionIdFromRepoPath(repoPath: string): string | null {
  const matched = repoPath.match(/(?:^|\/)src\/extensions\/([^/]+)(?:\/|$)/);
  if (matched) return matched[1];
  const rootless = repoPath.match(/^\/?extensions\/([^/]+)(?:\/|$)/);
  return rootless ? rootless[1] : null;
}
