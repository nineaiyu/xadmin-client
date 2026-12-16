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
