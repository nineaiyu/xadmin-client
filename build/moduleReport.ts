import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  collectDisabledFiles,
  listModuleLocaleFiles,
  listOwnedFiles,
  type ModuleManifest,
  type ModuleResolution
} from "../scripts/module-manifest-lib.mjs";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

export interface ModuleBuildReport {
  preset: string;
  enabled: string[];
  disabled: string[];
  included: string[];
  excluded: string[];
}

export interface ModuleBuildReportOptions {
  manifest: ModuleManifest;
  rootDir?: string;
  resolution: ModuleResolution;
  viewLoaderFiles: readonly string[];
  routeDeclarationFiles: readonly string[];
}

/** 生成构建报告 DTO：included 为保留文件，excluded 为禁用模块归属文件 */
export function buildModuleBuildReport(
  options: ModuleBuildReportOptions
): ModuleBuildReport {
  const rootDir = options.rootDir ?? CLIENT_ROOT;
  const enabled = new Set(options.resolution.enabled);
  const disabledFiles = collectDisabledFiles(
    options.manifest,
    rootDir,
    enabled
  );
  const localeRows = listModuleLocaleFiles(options.manifest, rootDir);
  const excluded = [
    ...disabledFiles.map(item => item.path),
    ...localeRows.filter(row => !enabled.has(row.module)).map(row => row.path)
  ].sort();
  const excludedSet = new Set(excluded);
  const includedSet = new Set<string>([
    ...options.viewLoaderFiles,
    ...options.routeDeclarationFiles
  ]);
  for (const item of listOwnedFiles(options.manifest, rootDir)) {
    if (enabled.has(item.module)) includedSet.add(item.path);
  }
  for (const row of localeRows) {
    if (enabled.has(row.module)) includedSet.add(row.path);
  }
  const included = [...includedSet]
    .filter(item => !excludedSet.has(item))
    .sort();
  return {
    preset: options.resolution.preset,
    enabled: [...options.resolution.enabled].sort(),
    disabled: [...options.resolution.disabled].sort(),
    included,
    excluded
  };
}
