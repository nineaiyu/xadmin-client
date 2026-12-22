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

type LocaleLoaderState = {
  loadedZh: Set<string>;
  loadingZh: Map<string, Promise<void>>;
  loadedEn: Set<string>;
  loadingEn: Map<string, Promise<void>>;
};

function createLoaderState(): LocaleLoaderState {
  return {
    loadedZh: new Set(),
    loadingZh: new Map(),
    loadedEn: new Set(),
    loadingEn: new Map()
  };
}

function ensureLocaleZh(
  kind: "module" | "extension",
  id: string,
  loader: ModuleLocaleLoader,
  state: LocaleLoaderState,
  host: LocaleLoaderHost
): Promise<void> {
  if (state.loadedZh.has(id)) return Promise.resolve();
  const pending = state.loadingZh.get(id);
  if (pending) return pending;
  const task = (async () => {
    const mod = await loader.zh();
    const messages = mod.default ?? {};
    const ownerOf = (key: string) => host.zhOwners.get(key);
    if (kind === "module") {
      host.setMergedZh(
        mergeModuleLocales(host.getMergedZh(), id, messages, {
          lang: "zh-CN",
          ownerOf
        })
      );
      for (const key of Object.keys(messages)) {
        host.zhOwners.set(key, moduleSourceLabel(id, "zh-CN"));
      }
    } else {
      const dir = extensionDirOfId(id);
      host.setMergedZh(
        mergeLazyExtensionLocale(
          host.getMergedZh(),
          { dir, messages },
          { lang: "zh-CN", ownerOf }
        )
      );
      const owner = host.extensionOwnerLabel(id);
      for (const key of Object.keys(messages)) host.zhOwners.set(key, owner);
    }
    state.loadedZh.add(id);
    host.syncZh();
  })().finally(() => state.loadingZh.delete(id));
  state.loadingZh.set(id, task);
  return task;
}

function ensureLocaleEn(
  kind: "module" | "extension",
  id: string,
  loader: ModuleLocaleLoader,
  state: LocaleLoaderState,
  host: LocaleLoaderHost
): Promise<void> {
  if (state.loadedEn.has(id)) return Promise.resolve();
  const pending = state.loadingEn.get(id);
  if (pending) return pending;
  const task = (async () => {
    if (kind === "module") host.markEnRequested();
    await host.loadHostEnBase();
    const mod = await loader.en();
    const messages = mod.default ?? {};
    const ownerOf = (key: string) => host.enOwners.get(key);
    if (kind === "module") {
      host.setMergedEn(
        mergeModuleLocales(host.getMergedEn(), id, messages, {
          lang: "en",
          ownerOf
        })
      );
      for (const key of Object.keys(messages)) {
        host.enOwners.set(key, moduleSourceLabel(id, "en"));
      }
    } else {
      const dir = extensionDirOfId(id);
      host.setMergedEn(
        mergeLazyExtensionLocale(
          host.getMergedEn(),
          { dir, messages },
          { lang: "en", ownerOf }
        )
      );
      const owner = host.extensionOwnerLabel(id);
      for (const key of Object.keys(messages)) host.enOwners.set(key, owner);
    }
    state.loadedEn.add(id);
    host.syncEn();
  })().finally(() => state.loadingEn.delete(id));
  state.loadingEn.set(id, task);
  return task;
}

export function createLocaleLoaders(host: LocaleLoaderHost) {
  const moduleState = createLoaderState();
  const extensionState = createLoaderState();
  const moduleLoader = (id: string) =>
    (moduleLocaleLoaders as Record<string, ModuleLocaleLoader>)[id];
  const extensionLoader = (id: string) =>
    (extensionLocaleLoaders as Record<string, ModuleLocaleLoader>)[id];

  /**
   * 按需加载模块独占词条并合并到当前语言包。
   * 首次加载 zh；当前语言为 en 或 `ensureLocale("en")` 已调用时同时加载 en；
   * 并发调用复用同一 Promise，已加载模块跳过，无词条 / 未启用模块静默跳过。
   */
  async function ensureModuleLocale(moduleId: string): Promise<void> {
    const loader = moduleLoader(moduleId);
    if (!loader) return;
    await ensureLocaleZh("module", moduleId, loader, moduleState, host);
    if (host.needsEn()) {
      await ensureLocaleEn("module", moduleId, loader, moduleState, host);
    }
  }

  /** 一次性加载全部启用模块的语言包（仅供测试环境预加载，不进入生产首屏路径） */
  async function ensureAllModuleLocales(): Promise<void> {
    const ids = Object.keys(moduleLocaleLoaders).sort();
    await Promise.all(ids.map(id => ensureModuleLocale(id)));
  }

  /** 按需加载源码扩展词条并合并到当前语言包（并发复用、命名冲突 fail-fast） */
  async function ensureExtensionLocale(extensionId: string): Promise<void> {
    const loader = extensionLoader(extensionId);
    if (!loader) return;
    await ensureLocaleZh(
      "extension",
      extensionId,
      loader,
      extensionState,
      host
    );
    if (host.needsEn()) {
      await ensureLocaleEn(
        "extension",
        extensionId,
        loader,
        extensionState,
        host
      );
    }
  }

  /** 一次性加载全部源码扩展语言包（仅供测试环境预加载，不进入生产首屏路径） */
  async function ensureAllExtensionLocales(): Promise<void> {
    const ids = Object.keys(extensionLocaleLoaders).sort();
    await Promise.all(ids.map(id => ensureExtensionLocale(id)));
  }

  /** 补齐已加载 zh 词条的模块 / 扩展现有 en 词条（语言切到 en 时调用） */
  async function ensureLoadedEn(): Promise<void> {
    const pendingModules = [...moduleState.loadedZh].map(id => {
      const loader = moduleLoader(id);
      return loader
        ? ensureLocaleEn("module", id, loader, moduleState, host)
        : Promise.resolve();
    });
    const pendingExtensions = [...extensionState.loadedZh].map(id => {
      const loader = extensionLoader(id);
      return loader
        ? ensureLocaleEn("extension", id, loader, extensionState, host)
        : Promise.resolve();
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
