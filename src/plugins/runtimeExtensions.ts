import { loadRuntimeExtension } from "@/sdk/plugin/runtime";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  normalizeRuntimeExtensionBaseUrl,
  parseRuntimeExtensionManifest,
  resolveRuntimeExtensionAssetUrl
} from "@/sdk/plugin/runtimeManifest";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import { registerRuntimeExtensionLocale } from "./i18n";
import { normalizeRuntimeExtensionLang } from "./runtimeLocaleRegistry";

/**
 * runtime 扩展宿主接入。
 *
 * 默认关闭：仅当 `VITE_RUNTIME_EXTENSIONS === "1"` 时拉取 `${baseUrl}/index.json`
 * （形状 `{"extensions":[...]}`）并逐个加载；任一条失败只告警，不阻塞启动、
 * 不向顶层抛错。扩展加载成功后按清单 `locales` 拉取词条 JSON 并注册到 i18n，
 * 词条失败只告警，不撤销扩展加载。重复调用只初始化一次（复用同一 Promise）。
 */
let initPromise: Promise<void> | null = null;

function readExtensionList(payload: unknown): unknown[] | null {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return null;
  }
  const extensions: unknown = Reflect.get(payload, "extensions");
  return Array.isArray(extensions) ? extensions : null;
}

/** 读取词条 JSON 响应并校验为普通对象 */
async function fetchLocaleMessages(
  url: string,
  fetchImpl: typeof fetch
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload: unknown = await response.json();
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new Error("词条响应必须是 JSON 对象");
  }
  return Object.fromEntries(Object.entries(payload));
}

/** 逐个拉取并注册清单声明的扩展词条（任一项失败仅告警） */
async function registerManifestLocales(
  manifest: RuntimeExtensionManifest,
  baseUrl: string,
  options: RuntimeExtensionLoadOptions
): Promise<void> {
  const locales = manifest.locales;
  if (!locales || Object.keys(locales).length === 0) return;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    console.warn(
      `[runtime-extensions] 当前环境缺少 fetch，跳过扩展词条加载：${manifest.id}`
    );
    return;
  }
  for (const [localeKey, relPath] of Object.entries(locales)) {
    try {
      const lang = normalizeRuntimeExtensionLang(localeKey);
      if (!lang) {
        console.warn(
          `[runtime-extensions] 扩展 ${manifest.id} 的词条语言不受支持：${localeKey}`
        );
        continue;
      }
      const url = resolveRuntimeExtensionAssetUrl(
        baseUrl,
        manifest.id,
        manifest.version,
        relPath
      );
      const messages = await fetchLocaleMessages(url, fetchImpl);
      registerRuntimeExtensionLocale(`runtime:${manifest.id}`, lang, messages);
    } catch (error) {
      console.warn(
        `[runtime-extensions] 扩展 ${manifest.id} 的词条加载失败：${localeKey}`,
        error
      );
    }
  }
}

async function loadIndexedExtension(
  raw: unknown,
  options: RuntimeExtensionLoadOptions,
  baseUrl: string
): Promise<void> {
  let manifest: RuntimeExtensionManifest;
  try {
    manifest = parseRuntimeExtensionManifest(raw);
  } catch (error) {
    console.warn("[runtime-extensions] 扩展清单非法，已跳过：", error);
    return;
  }
  try {
    const result = await loadRuntimeExtension(manifest, options);
    if (!result.ok) {
      console.warn(
        `[runtime-extensions] 扩展加载失败：${result.id || "<unknown>"}` +
          `（${result.code ?? "unknown"}）${result.error ?? ""}`
      );
      return;
    }
    await registerManifestLocales(manifest, baseUrl, options);
  } catch (error) {
    console.warn("[runtime-extensions] 扩展加载异常，已跳过：", error);
  }
}

async function runInitRuntimeExtensions(
  options: RuntimeExtensionLoadOptions
): Promise<void> {
  try {
    const baseUrl = normalizeRuntimeExtensionBaseUrl(
      options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
    );
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") {
      console.warn("[runtime-extensions] 当前环境缺少 fetch，跳过扩展加载");
      return;
    }
    const response = await fetchImpl(`${baseUrl}/index.json`);
    if (!response.ok) {
      console.warn(
        `[runtime-extensions] 拉取扩展索引失败：HTTP ${response.status}`
      );
      return;
    }
    const payload: unknown = await response.json();
    const list = readExtensionList(payload);
    if (!list) {
      console.warn(
        "[runtime-extensions] 扩展索引格式非法：缺少 extensions 数组"
      );
      return;
    }
    for (const item of list) {
      await loadIndexedExtension(item, options, baseUrl);
    }
  } catch (error) {
    console.warn("[runtime-extensions] 初始化扩展失败：", error);
  }
}

/** 初始化 runtime 扩展（默认关闭；开启时拉取索引并逐个加载，幂等） */
export function initRuntimeExtensions(
  options: RuntimeExtensionLoadOptions = {}
): Promise<void> {
  if (import.meta.env.VITE_RUNTIME_EXTENSIONS !== "1") {
    return Promise.resolve();
  }
  if (!initPromise) initPromise = runInitRuntimeExtensions(options);
  return initPromise;
}

/** 测试辅助：重置初始化幂等标记（不卸载已加载扩展） */
export function resetRuntimeExtensionsHost(): void {
  initPromise = null;
}
