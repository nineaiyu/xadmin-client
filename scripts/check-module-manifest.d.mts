// check-module-manifest.mjs 导出的校验入口类型声明（供单测引用）
import type {
  ModuleManifest,
  OfficialModulesOptions,
  OfficialModulesValidation
} from "./module-manifest-lib.mjs";

export interface ModuleManifestCheckOptions {
  rootDir?: string;
  manifest?: ModuleManifest;
  checkFiles?: boolean;
  serverDir?: string;
  env?: Record<string, string | undefined>;
  official?: OfficialModulesValidation;
}

export interface ModuleManifestCheckResult {
  ok: boolean;
  errors: string[];
  summary: {
    modules: number;
    i18nNamespaces: number;
    localeFiles: number;
  };
  official: OfficialModulesValidation;
}

export function checkModuleManifest(
  options?: ModuleManifestCheckOptions & OfficialModulesOptions
): ModuleManifestCheckResult;
