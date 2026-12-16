// i18n-locale-lib.mjs 类型声明（供单测引用）

export interface LocaleLeaf {
  type: string;
  value: unknown;
}

export interface LocaleLoadResult {
  leaves: Map<string, LocaleLeaf>;
  topKeys: Set<string>;
  error?: unknown;
}

export interface LocaleScope {
  dir: string;
  label: string;
  relPrefix: string;
}

export interface ScopedLocaleResult {
  zhLeaves: Map<string, LocaleLeaf>;
  enLeaves: Map<string, LocaleLeaf>;
  violations: string[];
  count: number;
}

export function loadLocale(file: string): LocaleLoadResult;
export function loadScopedLocales(
  scope: LocaleScope,
  owners: Map<string, string>
): ScopedLocaleResult;
