/**
 * runtime 扩展词条注册表（不直接依赖 vue-i18n，便于宿主与单测共享）。
 *
 * 维护 `runtimeLocaleSources`（dir -> lang -> messages）与顶层键归属表：
 * - 同 dir + 同语言相同内容重复注册幂等；内容不一致抛冲突错；
 * - 与宿主 / 静态扩展 / 已加载模块 / 其它 runtime 扩展顶层命名空间冲突 fail-fast；
 * - 仅记录与校验，写入 Composer 由 `i18n.ts` 负责。
 */
import type { LocaleMessages, LocaleMessageValue } from "./i18nLocales";

/** runtime 扩展词条支持的语言（归一后） */
export type RuntimeLocaleLang = "zh-CN" | "en";

export type RuntimeLocaleSource = {
  dir: string;
  messages: LocaleMessages;
};

export type PreparedRuntimeLocale = {
  lang: RuntimeLocaleLang;
  messages: LocaleMessages;
  /** false 表示同 dir 同语言相同内容重复注册（幂等跳过） */
  fresh: boolean;
};

/** 已注册 runtime 扩展词条：dir -> lang -> messages（幂等与冲突判定事实源） */
const runtimeLocaleSources = new Map<
  string,
  Map<RuntimeLocaleLang, LocaleMessages>
>();

/** 各语言顶层键归属（key -> dir），冲突报错定位用 */
const runtimeLocaleOwners: Record<RuntimeLocaleLang, Map<string, string>> = {
  "zh-CN": new Map(),
  en: new Map()
};

/** 语言归一：zh-CN / zh -> zh-CN，en -> en；不支持的语言返回 null */
export function normalizeRuntimeExtensionLang(
  lang: string
): RuntimeLocaleLang | null {
  if (lang === "zh-CN" || lang === "zh") return "zh-CN";
  if (lang === "en") return "en";
  return null;
}

/** runtime 扩展词条归属展示名（冲突报错定位用） */
export function runtimeLocaleOwnerLabel(dir: string): string {
  return `runtime 扩展 ${dir}`;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLocaleMessageValue(value: unknown): value is LocaleMessageValue {
  if (typeof value === "string") return true;
  if (Array.isArray(value)) return value.every(isLocaleMessageValue);
  if (isPlainRecord(value)) {
    return Object.values(value).every(isLocaleMessageValue);
  }
  return false;
}

/** 校验并拷贝词条对象（只接受字符串 / 数组 / 对象嵌套） */
function toLocaleMessages(
  raw: Record<string, unknown>,
  dir: string,
  lang: RuntimeLocaleLang
): LocaleMessages {
  if (!isPlainRecord(raw)) {
    throw new Error(`runtime 扩展词条必须是对象（扩展 ${dir}，语言 ${lang}）`);
  }
  const result: LocaleMessages = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!isLocaleMessageValue(value)) {
      throw new Error(
        `runtime 扩展词条值不合法: ${key}（扩展 ${dir}，语言 ${lang}）`
      );
    }
    result[key] = value;
  }
  return result;
}

/** 稳定序列化（对象键排序），用于同内容判定与差异键定位 */
function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(",")}]`;
  }
  if (isPlainRecord(value)) {
    const keys = Object.keys(value).sort();
    const body = keys
      .map(item => `${JSON.stringify(item)}:${canonicalStringify(value[item])}`)
      .join(",");
    return `{${body}}`;
  }
  return JSON.stringify(value);
}

function assertNoConflict(
  dir: string,
  lang: RuntimeLocaleLang,
  messages: LocaleMessages,
  externalOwnerOf: (key: string) => string | undefined
): void {
  const owners = runtimeLocaleOwners[lang];
  for (const key of Object.keys(messages)) {
    const external = externalOwnerOf(key);
    if (external) {
      throw new Error(
        `runtime 扩展词条顶层键冲突: ${key}（runtime 扩展 ${dir} 的 ${lang} 词条与 ${external} 同名）`
      );
    }
    const otherDir = owners.get(key);
    if (otherDir) {
      throw new Error(
        `runtime 扩展词条顶层键冲突: ${key}（runtime 扩展 ${dir} 与 ${runtimeLocaleOwnerLabel(otherDir)} 同名）`
      );
    }
  }
}

/** 找出同 dir + 同语言重复注册时内容不一致的顶层键（排序后返回） */
function changedTopLevelKeys(
  existing: LocaleMessages,
  next: LocaleMessages
): string[] {
  const keys = new Set([...Object.keys(existing), ...Object.keys(next)]);
  return [...keys]
    .filter(
      key => canonicalStringify(existing[key]) !== canonicalStringify(next[key])
    )
    .sort();
}

/**
 * 校验并登记单个 runtime 扩展词条（不写 i18n Composer）。
 * 冲突 / 语言不支持 / 词条非法均抛错，且不留下半注册状态；
 * 同 dir + 同语言相同内容返回 `fresh: false`（幂等）。
 */
export function prepareRuntimeLocaleRegistration(
  dir: string,
  lang: string,
  rawMessages: Record<string, unknown>,
  externalOwnerOf: (key: string) => string | undefined
): PreparedRuntimeLocale {
  const normalized = normalizeRuntimeExtensionLang(lang);
  if (!normalized) {
    throw new Error(
      `runtime 扩展词条语言不受支持: ${lang}（扩展 ${dir}，仅支持 zh-CN/zh/en）`
    );
  }
  const messages = toLocaleMessages(rawMessages, dir, normalized);
  const existing = runtimeLocaleSources.get(dir)?.get(normalized);
  if (existing) {
    if (canonicalStringify(existing) === canonicalStringify(messages)) {
      return { lang: normalized, messages: existing, fresh: false };
    }
    throw new Error(
      `runtime 扩展词条重复注册内容冲突: ${changedTopLevelKeys(existing, messages).join(", ")}` +
        `（扩展 ${dir} 的 ${normalized} 词条与已注册内容不一致）`
    );
  }
  assertNoConflict(dir, normalized, messages, externalOwnerOf);
  let byLang = runtimeLocaleSources.get(dir);
  if (!byLang) {
    byLang = new Map();
    runtimeLocaleSources.set(dir, byLang);
  }
  byLang.set(normalized, messages);
  const owners = runtimeLocaleOwners[normalized];
  for (const key of Object.keys(messages)) owners.set(key, dir);
  return { lang: normalized, messages, fresh: true };
}

/** 某语言已登记的全部 runtime 扩展词条（按 dir 升序，供 en 懒加载合并） */
export function listRuntimeLocaleSources(
  lang: RuntimeLocaleLang
): RuntimeLocaleSource[] {
  const rows: RuntimeLocaleSource[] = [];
  for (const [dir, byLang] of runtimeLocaleSources) {
    const messages = byLang.get(lang);
    if (messages) rows.push({ dir, messages });
  }
  return rows.sort((a, b) => a.dir.localeCompare(b.dir));
}
