// 多组件库的国际化和本地项目国际化兼容
import { createI18n, type Composer, type I18n } from "vue-i18n";
import { ref, watch, type App } from "vue";
import { responsiveStorageNameSpace } from "@/config";
import { storageLocal } from "@pureadmin/utils";
// 启用模块 / 源码扩展的 locale 懒加载映射由模块裁剪插件按清单生成（禁用模块不进入产物）
import {
  extensionLocaleLoaders,
  extensionLocaleNamespaces,
  moduleLocaleLoaders
} from "virtual:xadmin-module-locales";
import {
  extensionDirOfId,
  getObjectKeys,
  loadEagerLocale,
  loadLazyLocaleFrom,
  mergeExtensionLocales,
  mergeLazyExtensionLocale,
  mergeModuleLocales,
  moduleSourceLabel,
  type ExtensionLocaleSource,
  type LocaleMessages,
  type LocaleModule
} from "./i18nLocales";
import {
  listRuntimeLocaleSources,
  normalizeRuntimeExtensionLang,
  prepareRuntimeLocaleRegistration,
  replaceRuntimeLocaleSources,
  runtimeExtensionLocaleDir,
  runtimeLocaleOwnerLabel,
  type RuntimeLocaleChange,
  type RuntimeLocaleEntry,
  type RuntimeLocaleLang
} from "./runtimeLocaleRegistry";

// element-plus 国际化（zh 随首屏；en 在 ensureLocale 内动态加载，避免进入首屏闭包）
import zhLocale from "element-plus/es/locale/lang/zh-cn";

export { mergeExtensionLocales, mergeModuleLocales };
export type { ExtensionLocaleSource };

// 语言包按需加载：宿主 zh-CN 是默认语言与源语言（transformI18n 的同步 key 探测依赖它），
// 随首屏 eager 加载；宿主 en、模块独占词条（src/modules/<id>/locales）与源码扩展词条
// （src/extensions/<ext>/locales）均按需懒加载，避免非首屏语料进入首屏闭包。
type ModuleLocaleLoader = {
  zh: () => Promise<LocaleModule>;
  en: () => Promise<LocaleModule>;
};

const eagerLocaleFiles = import.meta.glob("../../locales/zh-CN.{yaml,yml}", {
  eager: true
});
const lazyLocaleFiles = import.meta.glob([
  "../../locales/*.{yaml,yml}",
  "!../../locales/zh-CN.{yaml,yml}"
]);

/** 宿主 zh 语料（eager，仅初始化一次）；其它语言与 en 一样按需懒加载 */
const hostZhMessages = loadEagerLocale(eagerLocaleFiles, "zh-CN");
/** 宿主 + 已加载模块 / 扩展的 zh 词条（不含 element-plus 词条） */
let mergedZhMessages: LocaleMessages = { ...hostZhMessages };
/** zh 顶层命名空间归属（冲突报错定位用） */
const zhOwners = new Map<string, string>();
for (const key of Object.keys(hostZhMessages)) {
  zhOwners.set(key, "宿主 locales/zh-CN.yaml");
}

/** 扩展冲突定位标签（与静态合并的「扩展目录 <dir>」口径一致） */
function extensionOwnerLabel(extensionId: string): string {
  return `扩展目录 ${extensionDirOfId(extensionId)}`;
}

/** 启动期即登记全部静态扩展的顶层命名空间，保证与 runtime 扩展冲突尽早 fail-fast */
function seedStaticExtensionNamespaces(owners: Map<string, string>) {
  for (const [extensionId, namespaces] of Object.entries(
    extensionLocaleNamespaces
  )) {
    const label = extensionOwnerLabel(extensionId);
    for (const key of namespaces) {
      const owner = owners.get(key);
      if (owner) {
        throw new Error(
          `扩展词条顶层键冲突: ${key}（${extensionDirOfId(extensionId)} 与 ${owner} 同名）`
        );
      }
      owners.set(key, label);
    }
  }
}

seedStaticExtensionNamespaces(zhOwners);

/** 当前已加载的 en 词条（宿主 + 扩展 + 已加载模块，不含 element-plus 词条） */
let mergedEnMessages: LocaleMessages = {};
const enOwners = new Map<string, string>();
// en 宿主命名空间尚未加载，先占位静态扩展命名空间，使 runtime 扩展注册冲突可提前发现
seedStaticExtensionNamespaces(enOwners);
let hostEnLoaded = false;
let hostEnLoading: Promise<void> | null = null;
let elementPlusEnLocale: LocaleMessages | null = null;

export const localesConfigs: Record<string, LocaleMessages> = {
  zh: { ...mergedZhMessages, ...zhLocale }
};

/**
 * 词条版本号：`transformI18n` 读取它建立响应式依赖，使动态注册的模块 /
 * runtime 扩展词条在已渲染组件中即时刷新（vue-i18n 的 setLocaleMessage
 * 只改浅层 messages 对象属性，不触发渲染 effect 重算）。
 */
const localeRevision = ref(0);

/** 刷新 key 缓存并写入 i18n 中文语料（模块词条加载后调用） */
function syncZhMessage() {
  keysCache.clear();
  localesConfigs.zh = { ...mergedZhMessages, ...zhLocale };
  (i18n.global as Composer).setLocaleMessage("zh", localesConfigs.zh);
  localeRevision.value += 1;
}

/** 写入 i18n 英文语料（宿主 en 就绪后才允许调用） */
function syncEnMessage() {
  if (!hostEnLoaded) return;
  keysCache.clear();
  const messages = {
    ...mergedEnMessages,
    ...(elementPlusEnLocale ?? {})
  };
  localesConfigs.en = messages;
  (i18n.global as Composer).setLocaleMessage("en", messages);
  localeRevision.value += 1;
}

/** 某语言顶层键的非本扩展归属（宿主题名 / 外部归属返回其标签，本扩展返回 undefined） */
function runtimeLocaleOwnerOf(
  dir: string,
  lang: RuntimeLocaleLang,
  key: string
): string | undefined {
  const owner = lang === "zh-CN" ? zhOwners.get(key) : enOwners.get(key);
  return owner === runtimeLocaleOwnerLabel(dir) ? undefined : owner;
}

/** 将单语言词条变更应用到 i18n 语料与归属表；en 未加载时仅更新登记表 */
function applyRuntimeLocaleChange(
  dir: string,
  change: RuntimeLocaleChange
): boolean {
  const ownerLabel = runtimeLocaleOwnerLabel(dir);
  const isZh = change.lang === "zh-CN";
  if (!isZh && !hostEnLoaded) return false;
  const merged = isZh ? mergedZhMessages : mergedEnMessages;
  const owners = isZh ? zhOwners : enOwners;
  for (const key of Object.keys(change.previous ?? {})) {
    if (owners.get(key) !== ownerLabel) continue;
    delete merged[key];
    owners.delete(key);
  }
  if (change.next) {
    Object.assign(merged, change.next);
    for (const key of Object.keys(change.next)) owners.set(key, ownerLabel);
  }
  return true;
}

/**
 * 注册 runtime 扩展词条（顶层命名空间合并进 zh / en 语言包）。
 *
 * - 语言归一：`zh-CN` / `zh` → `zh-CN`，`en` → `en`，其它语言抛错；
 * - 与宿主 / 静态扩展 / 已加载模块 / 其它 runtime 扩展同名顶层键 fail-fast；
 * - 同 dir + 同语言相同内容幂等，不同内容抛冲突错；
 * - zh 即时生效；en 未懒加载时先登记，`ensureLocale("en")` 合并基线时并入。
 */
export function registerRuntimeExtensionLocale(
  dir: string,
  lang: string,
  messages: Record<string, unknown>
): void {
  const normalized = normalizeRuntimeExtensionLang(lang);
  if (!normalized) {
    throw new Error(
      `runtime 扩展词条语言不受支持: ${lang}（扩展 ${dir}，仅支持 zh-CN/zh/en）`
    );
  }
  const prepared = prepareRuntimeLocaleRegistration(
    dir,
    normalized,
    messages,
    key => runtimeLocaleOwnerOf(dir, normalized, key)
  );
  if (!prepared.fresh) return;
  const ownerLabel = runtimeLocaleOwnerLabel(dir);
  if (prepared.lang === "zh-CN") {
    Object.assign(mergedZhMessages, prepared.messages);
    for (const key of Object.keys(prepared.messages)) {
      zhOwners.set(key, ownerLabel);
    }
    syncZhMessage();
  } else if (hostEnLoaded) {
    Object.assign(mergedEnMessages, prepared.messages);
    for (const key of Object.keys(prepared.messages)) {
      enOwners.set(key, ownerLabel);
    }
    syncEnMessage();
  }
}

/**
 * 替换（或清空）runtime 扩展词条：先完整校验再原子切换登记表，
 * 按语言刷新语料与响应式版本；`extensionId` 可传扩展 id 或 `runtime:` 前缀。
 * 仅移除该扩展注入且归属未变的键，宿主 / 其它扩展同名词条不受影响。
 */
export function replaceRuntimeExtensionLocales(
  extensionId: string,
  entries: readonly RuntimeLocaleEntry[]
): void {
  const dir = runtimeExtensionLocaleDir(extensionId);
  const changes = replaceRuntimeLocaleSources(dir, entries, (lang, key) =>
    runtimeLocaleOwnerOf(dir, lang, key)
  );
  let zhChanged = false;
  let enChanged = false;
  for (const change of changes) {
    if (!applyRuntimeLocaleChange(dir, change)) continue;
    if (change.lang === "zh-CN") zhChanged = true;
    else enChanged = true;
  }
  if (zhChanged) syncZhMessage();
  if (enChanged) syncEnMessage();
}

/** 注销 runtime 扩展词条（卸载 / 热更新清理）：清空该扩展注入的词条 */
export function unregisterRuntimeExtensionLocales(extensionId: string): void {
  replaceRuntimeExtensionLocales(extensionId, []);
}

/** 加载宿主 en 基线（宿主 en + element-plus en；静态扩展 en 按扩展懒加载），并发调用复用同一 Promise */
function loadHostEnBase(): Promise<void> {
  if (hostEnLoaded) return Promise.resolve();
  if (hostEnLoading) return hostEnLoading;
  hostEnLoading = (async () => {
    const [hostEn, ep] = await Promise.all([
      loadLazyLocaleFrom(lazyLocaleFiles, "en"),
      import("element-plus/es/locale/lang/en")
    ]);
    const nextOwners = new Map<string, string>();
    for (const key of Object.keys(hostEn)) {
      nextOwners.set(key, "宿主 locales/en.yaml");
    }
    seedStaticExtensionNamespaces(nextOwners);
    // 已登记的 runtime 扩展 en 词条（可能在 en 懒加载前注册）参与合并与冲突检查
    const runtimeEn: LocaleMessages = {};
    for (const source of listRuntimeLocaleSources("en")) {
      for (const [key, value] of Object.entries(source.messages)) {
        const owner = nextOwners.get(key);
        if (owner) {
          throw new Error(
            `runtime 扩展词条顶层键冲突: ${key}（runtime 扩展 ${source.dir} 的 en 词条与 ${owner} 同名）`
          );
        }
        nextOwners.set(key, runtimeLocaleOwnerLabel(source.dir));
        runtimeEn[key] = value;
      }
    }
    mergedEnMessages = { ...hostEn, ...runtimeEn };
    enOwners.clear();
    for (const [key, owner] of nextOwners) enOwners.set(key, owner);
    elementPlusEnLocale = ep.default as LocaleMessages;
    hostEnLoaded = true;
    hostEnLoading = null;
    syncEnMessage();
  })().catch(error => {
    hostEnLoading = null;
    throw error;
  });
  return hostEnLoading;
}

/** 单个模块的 zh 加载状态与 Promise（并发复用，失败后可重试） */
const loadedZhModules = new Set<string>();
const loadingZhModules = new Map<string, Promise<void>>();
const loadedEnModules = new Set<string>();
const loadingEnModules = new Map<string, Promise<void>>();
/** 单个源码扩展的加载状态与 Promise（并发复用，失败后可重试） */
const loadedZhExtensions = new Set<string>();
const loadingZhExtensions = new Map<string, Promise<void>>();
const loadedEnExtensions = new Set<string>();
const loadingEnExtensions = new Map<string, Promise<void>>();
let enRequested = false;

function ensureModuleZh(moduleId: string, loader: ModuleLocaleLoader) {
  if (loadedZhModules.has(moduleId)) return Promise.resolve();
  const pending = loadingZhModules.get(moduleId);
  if (pending) return pending;
  const task = (async () => {
    const mod = await loader.zh();
    const messages = mod.default ?? {};
    mergedZhMessages = mergeModuleLocales(
      mergedZhMessages,
      moduleId,
      messages,
      {
        lang: "zh-CN",
        ownerOf: key => zhOwners.get(key)
      }
    );
    for (const key of Object.keys(messages)) {
      zhOwners.set(key, moduleSourceLabel(moduleId, "zh-CN"));
    }
    loadedZhModules.add(moduleId);
    syncZhMessage();
  })().finally(() => loadingZhModules.delete(moduleId));
  loadingZhModules.set(moduleId, task);
  return task;
}

function ensureModuleEn(moduleId: string, loader: ModuleLocaleLoader) {
  if (loadedEnModules.has(moduleId)) return Promise.resolve();
  const pending = loadingEnModules.get(moduleId);
  if (pending) return pending;
  const task = (async () => {
    enRequested = true;
    await loadHostEnBase();
    const mod = await loader.en();
    const messages = mod.default ?? {};
    mergedEnMessages = mergeModuleLocales(
      mergedEnMessages,
      moduleId,
      messages,
      {
        lang: "en",
        ownerOf: key => enOwners.get(key)
      }
    );
    for (const key of Object.keys(messages)) {
      enOwners.set(key, moduleSourceLabel(moduleId, "en"));
    }
    loadedEnModules.add(moduleId);
    syncEnMessage();
  })().finally(() => loadingEnModules.delete(moduleId));
  loadingEnModules.set(moduleId, task);
  return task;
}

function needsEnLocale() {
  return enRequested || currentLocale() === "en";
}

/**
 * 按需加载模块独占词条并合并到当前语言包。
 *
 * - 首次加载 zh；当前语言为 en 或 `ensureLocale("en")` 已调用时同时加载 en；
 * - 同一模块的并发调用复用同一 Promise，已加载模块直接跳过；
 * - 顶层命名空间冲突 fail-fast（含键名与来源）；
 * - 无独占词条或未启用的模块（虚拟映射中不存在）静默跳过。
 */
export async function ensureModuleLocale(moduleId: string): Promise<void> {
  const loader = (moduleLocaleLoaders as Record<string, ModuleLocaleLoader>)[
    moduleId
  ];
  if (!loader) return;
  await ensureModuleZh(moduleId, loader);
  if (needsEnLocale()) await ensureModuleEn(moduleId, loader);
}

/** 一次性加载全部启用模块的语言包（仅供测试环境预加载，不进入生产首屏路径） */
export async function ensureAllModuleLocales(): Promise<void> {
  const ids = Object.keys(moduleLocaleLoaders).sort();
  await Promise.all(ids.map(id => ensureModuleLocale(id)));
}

function ensureExtensionZh(extensionId: string, loader: ModuleLocaleLoader) {
  if (loadedZhExtensions.has(extensionId)) return Promise.resolve();
  const pending = loadingZhExtensions.get(extensionId);
  if (pending) return pending;
  const task = (async () => {
    const mod = await loader.zh();
    const messages = mod.default ?? {};
    const dir = extensionDirOfId(extensionId);
    mergedZhMessages = mergeLazyExtensionLocale(
      mergedZhMessages,
      { dir, messages },
      {
        lang: "zh-CN",
        ownerOf: key => zhOwners.get(key)
      }
    );
    const ownerLabel = extensionOwnerLabel(extensionId);
    for (const key of Object.keys(messages)) zhOwners.set(key, ownerLabel);
    loadedZhExtensions.add(extensionId);
    syncZhMessage();
  })().finally(() => loadingZhExtensions.delete(extensionId));
  loadingZhExtensions.set(extensionId, task);
  return task;
}

function ensureExtensionEn(extensionId: string, loader: ModuleLocaleLoader) {
  if (loadedEnExtensions.has(extensionId)) return Promise.resolve();
  const pending = loadingEnExtensions.get(extensionId);
  if (pending) return pending;
  const task = (async () => {
    await loadHostEnBase();
    const mod = await loader.en();
    const messages = mod.default ?? {};
    const dir = extensionDirOfId(extensionId);
    mergedEnMessages = mergeLazyExtensionLocale(
      mergedEnMessages,
      { dir, messages },
      {
        lang: "en",
        ownerOf: key => enOwners.get(key)
      }
    );
    const ownerLabel = extensionOwnerLabel(extensionId);
    for (const key of Object.keys(messages)) enOwners.set(key, ownerLabel);
    loadedEnExtensions.add(extensionId);
    syncEnMessage();
  })().finally(() => loadingEnExtensions.delete(extensionId));
  loadingEnExtensions.set(extensionId, task);
  return task;
}

/**
 * 按需加载源码扩展词条并合并到当前语言包。
 *
 * - 首次加载 zh；当前语言为 en 或 `ensureLocale("en")` 已调用时同时加载 en；
 * - 同一扩展的并发调用复用同一 Promise，已加载扩展直接跳过；
 * - 顶层命名空间与宿主 / 其它扩展 / 模块 / runtime 扩展冲突 fail-fast；
 * - 无语言包的扩展静默跳过。
 */
export async function ensureExtensionLocale(
  extensionId: string
): Promise<void> {
  const loader = (extensionLocaleLoaders as Record<string, ModuleLocaleLoader>)[
    extensionId
  ];
  if (!loader) return;
  await ensureExtensionZh(extensionId, loader);
  if (needsEnLocale()) await ensureExtensionEn(extensionId, loader);
}

/** 一次性加载全部源码扩展语言包（仅供测试环境预加载，不进入生产首屏路径） */
export async function ensureAllExtensionLocales(): Promise<void> {
  const ids = Object.keys(extensionLocaleLoaders).sort();
  await Promise.all(ids.map(id => ensureExtensionLocale(id)));
}

export const i18n: I18n = createI18n({
  legacy: false,
  locale:
    storageLocal().getItem<StorageConfigs>(
      `${responsiveStorageNameSpace()}locale`
    )?.locale ?? "zh",
  // 回退链以中文语料优先：zh 常驻（eager），en 是懒加载语言——
  // 回退 en 会让「中文界面里动态 key 缺失」呈现英文文案；zh/en 词条对称由
  // locale-keys 守护保证，回退 zh 仍能给出可读文案而非英文串
  fallbackLocale: "zh",
  messages: localesConfigs
});

/** 将展开的key缓存 */
const keysCache: Map<string, Set<string>> = new Map();
const flatI18n = (prefix = "zh-CN") => {
  let cache = keysCache.get(prefix);
  if (!cache) {
    const messages = prefix === "zh-CN" ? mergedZhMessages : mergedEnMessages;
    cache = getObjectKeys(messages);
    keysCache.set(prefix, cache);
  }
  return cache;
};

/**
 * 国际化转换工具函数（自动读取根目录locales文件夹下文件进行国际化匹配）
 * @param message message
 * @returns 转化后的message
 */
export function transformI18n(message: string | Record<string, string> = "") {
  // 建立对词条变更的响应式依赖（动态词条注册后已渲染组件随之更新）
  void localeRevision.value;
  if (!message) {
    return "";
  }

  // 处理存储动态路由的title,格式 {zh:"",en:""}
  if (typeof message === "object") {
    const locale = i18n.global.locale;
    const current = typeof locale === "string" ? locale : locale.value;
    return message[current];
  }

  // 命中片段用于判断「是否带命名空间」（.input 即完整原文）
  const matchedInput = message.match(/(\S*)\./)?.input;

  // legacy: false 下 global 为 Composer（I18n 类型的 global 是 Composer | VueI18n 联合，此处收窄）
  const composer = i18n.global as Composer;

  if (matchedInput && flatI18n("zh-CN").has(matchedInput)) {
    return composer.t(message);
  } else if (!matchedInput && Object.hasOwn(mergedZhMessages, message)) {
    // 兼容非嵌套形式的国际化写法
    return composer.t(message);
  } else {
    return message;
  }
}

/** 此函数只是配合i18n Ally插件来进行国际化智能提示，并无实际意义（只对提示起作用），如果不需要国际化可删除 */
export const $t = (key: string) => key;

/**
 * 按需加载语言包（en 不随首屏闭包）。
 *
 * zh 为默认语言（eager 已就绪）；en 首次需要时动态加载 en.yaml + element-plus en locale
 * + 已加载模块的 en 词条并写入 i18n（setLocaleMessage）。调用点：app.mount 前
 * （初始语言为 en 时）与语言切换处。
 */
let enLoaded = false;
/** 进行中的 en 加载：并发调用复用同一 Promise，避免重复拉取语料 */
let enLoading: Promise<void> | null = null;
export async function ensureLocale(locale?: string) {
  // legacy: false 下 global 为 Composer（I18n 类型的 locale 是 string | WritableComputedRef 联合，此处收窄）
  const rawLocale = i18n.global.locale;
  const current = typeof rawLocale === "string" ? rawLocale : rawLocale.value;
  const target = locale ?? String(current);
  if (target !== "en") return;
  enRequested = true;
  if (enLoaded) return;
  if (enLoading) return enLoading;
  enLoading = (async () => {
    await loadHostEnBase();
    const pendingModules = [...loadedZhModules].map(id => {
      const loader = (
        moduleLocaleLoaders as Record<string, ModuleLocaleLoader>
      )[id];
      return loader ? ensureModuleEn(id, loader) : Promise.resolve();
    });
    const pendingExtensions = [...loadedZhExtensions].map(id => {
      const loader = (
        extensionLocaleLoaders as Record<string, ModuleLocaleLoader>
      )[id];
      return loader ? ensureExtensionEn(id, loader) : Promise.resolve();
    });
    await Promise.all([...pendingModules, ...pendingExtensions]);
    enLoaded = true;
    enLoading = null;
  })().catch(error => {
    enLoading = null;
    throw error;
  });
  return enLoading;
}

// 兜底：任何路径把 locale 切成 en（站点配置恢复、布局初始化等）时自动补齐语言包，
// 避免出现「locale=en 但 en 语料未加载」的 key 泄漏；同时把 html.lang 与语言保持同步
// （index.html 是静态产物，构建期不知道运行时语言——影响无障碍与浏览器翻译判定）
const localeRef = i18n.global.locale;
if (typeof localeRef !== "string") {
  watch(localeRef, value => {
    const locale = String(value);
    document.documentElement.lang = locale === "zh" ? "zh-CN" : locale;
    void ensureLocale(locale);
  });
}

/** 当前界面语言标记（utils / 事件回调内无组件上下文时取值用，如列表连接符口径） */
export function currentLocale(): string {
  return typeof localeRef === "string" ? localeRef : String(localeRef.value);
}

export function useI18n(app: App) {
  app.use(i18n);
}
