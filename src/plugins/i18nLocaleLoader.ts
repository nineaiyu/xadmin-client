/**
 * 模块与源码扩展词条的按需加载器（加载状态、并发复用与合并写入）。
 *
 * 宿主状态与语料写入回调由 `i18n.ts` 注入，避免循环依赖；虚拟映射仍在此处读取，
 * 未启用模块 / 不存在语言包的扩展直接静默跳过。
 */
import {
  extensionLocaleLoaders,
  moduleLocaleLoaders
} from "virtual:xadmin-module-locales";
import {
  extensionDirOfId,
  mergeLazyExtensionLocale,
  mergeModuleLocales,
  moduleSourceLabel,
  type LocaleMessages,
  type LocaleModule
} from "./i18nLocales";

type ModuleLocaleLoader = {
  zh: () => Promise<LocaleModule>;
  en: () => Promise<LocaleModule>;
};

export type LocaleLoaderHost = {
  getMergedZh: () => LocaleMessages;
  setMergedZh: (messages: LocaleMessages) => void;
  getMergedEn: () => LocaleMessages;
  setMergedEn: (messages: LocaleMessages) => void;
  zhOwners: Map<string, string>;
  enOwners: Map<string, string>;
  loadHostEnBase: () => Promise<void>;
  syncZh: () => void;
  syncEn: () => void;
  needsEn: () => boolean;
  markEnRequested: () => void;
  extensionOwnerLabel: (extensionId: string) => string;
};

export function createLocaleLoaders(host: LocaleLoaderHost) {
  /** 单个模块的 zh / en 加载状态与 Promise（并发复用，失败后可重试） */
  const loadedZhModules = new Set<string>();
  const loadingZhModules = new Map<string, Promise<void>>();
  const loadedEnModules = new Set<string>();
  const loadingEnModules = new Map<string, Promise<void>>();
  /** 单个源码扩展的加载状态与 Promise（并发复用，失败后可重试） */
  const loadedZhExtensions = new Set<string>();
  const loadingZhExtensions = new Map<string, Promise<void>>();
  const loadedEnExtensions = new Set<string>();
  const loadingEnExtensions = new Map<string, Promise<void>>();

  function ensureModuleZh(moduleId: string, loader: ModuleLocaleLoader) {
    if (loadedZhModules.has(moduleId)) return Promise.resolve();
    const pending = loadingZhModules.get(moduleId);
    if (pending) return pending;
    const task = (async () => {
      const mod = await loader.zh();
      const messages = mod.default ?? {};
      host.setMergedZh(
        mergeModuleLocales(host.getMergedZh(), moduleId, messages, {
          lang: "zh-CN",
          ownerOf: key => host.zhOwners.get(key)
        })
      );
      for (const key of Object.keys(messages)) {
        host.zhOwners.set(key, moduleSourceLabel(moduleId, "zh-CN"));
      }
      loadedZhModules.add(moduleId);
      host.syncZh();
    })().finally(() => loadingZhModules.delete(moduleId));
    loadingZhModules.set(moduleId, task);
    return task;
  }

  function ensureModuleEn(moduleId: string, loader: ModuleLocaleLoader) {
    if (loadedEnModules.has(moduleId)) return Promise.resolve();
    const pending = loadingEnModules.get(moduleId);
    if (pending) return pending;
    const task = (async () => {
      host.markEnRequested();
      await host.loadHostEnBase();
      const mod = await loader.en();
      const messages = mod.default ?? {};
      host.setMergedEn(
        mergeModuleLocales(host.getMergedEn(), moduleId, messages, {
          lang: "en",
          ownerOf: key => host.enOwners.get(key)
        })
      );
      for (const key of Object.keys(messages)) {
        host.enOwners.set(key, moduleSourceLabel(moduleId, "en"));
      }
      loadedEnModules.add(moduleId);
      host.syncEn();
    })().finally(() => loadingEnModules.delete(moduleId));
    loadingEnModules.set(moduleId, task);
    return task;
  }

  /**
   * 按需加载模块独占词条并合并到当前语言包。
   *
   * - 首次加载 zh；当前语言为 en 或 `ensureLocale("en")` 已调用时同时加载 en；
   * - 同一模块的并发调用复用同一 Promise，已加载模块直接跳过；
   * - 顶层命名空间冲突 fail-fast（含键名与来源）；
   * - 无独占词条或未启用的模块（虚拟映射中不存在）静默跳过。
   */
  async function ensureModuleLocale(moduleId: string): Promise<void> {
    const loader = (moduleLocaleLoaders as Record<string, ModuleLocaleLoader>)[
      moduleId
    ];
    if (!loader) return;
    await ensureModuleZh(moduleId, loader);
    if (host.needsEn()) await ensureModuleEn(moduleId, loader);
  }

  /** 一次性加载全部启用模块的语言包（仅供测试环境预加载，不进入生产首屏路径） */
  async function ensureAllModuleLocales(): Promise<void> {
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
      host.setMergedZh(
        mergeLazyExtensionLocale(
          host.getMergedZh(),
          { dir, messages },
          {
            lang: "zh-CN",
            ownerOf: key => host.zhOwners.get(key)
          }
        )
      );
      const ownerLabel = host.extensionOwnerLabel(extensionId);
      for (const key of Object.keys(messages)) {
        host.zhOwners.set(key, ownerLabel);
      }
      loadedZhExtensions.add(extensionId);
      host.syncZh();
    })().finally(() => loadingZhExtensions.delete(extensionId));
    loadingZhExtensions.set(extensionId, task);
    return task;
  }

  function ensureExtensionEn(extensionId: string, loader: ModuleLocaleLoader) {
    if (loadedEnExtensions.has(extensionId)) return Promise.resolve();
    const pending = loadingEnExtensions.get(extensionId);
    if (pending) return pending;
    const task = (async () => {
      await host.loadHostEnBase();
      const mod = await loader.en();
      const messages = mod.default ?? {};
      const dir = extensionDirOfId(extensionId);
      host.setMergedEn(
        mergeLazyExtensionLocale(
          host.getMergedEn(),
          { dir, messages },
          {
            lang: "en",
            ownerOf: key => host.enOwners.get(key)
          }
        )
      );
      const ownerLabel = host.extensionOwnerLabel(extensionId);
      for (const key of Object.keys(messages)) {
        host.enOwners.set(key, ownerLabel);
      }
      loadedEnExtensions.add(extensionId);
      host.syncEn();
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
  async function ensureExtensionLocale(extensionId: string): Promise<void> {
    const loader = (
      extensionLocaleLoaders as Record<string, ModuleLocaleLoader>
    )[extensionId];
    if (!loader) return;
    await ensureExtensionZh(extensionId, loader);
    if (host.needsEn()) await ensureExtensionEn(extensionId, loader);
  }

  /** 一次性加载全部源码扩展语言包（仅供测试环境预加载，不进入生产首屏路径） */
  async function ensureAllExtensionLocales(): Promise<void> {
    const ids = Object.keys(extensionLocaleLoaders).sort();
    await Promise.all(ids.map(id => ensureExtensionLocale(id)));
  }

  /** 补齐已加载 zh 词条的模块 / 扩展现有 en 词条（语言切到 en 时调用） */
  async function ensureLoadedEn(): Promise<void> {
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
  }

  return {
    ensureModuleLocale,
    ensureAllModuleLocales,
    ensureExtensionLocale,
    ensureAllExtensionLocales,
    ensureLoadedEn
  };
}
