import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  normalizeRuntimeExtensionBaseUrl,
  resolveRuntimeExtensionAssetUrl
} from "@/sdk/plugin/runtimeManifest";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import { replaceRuntimeExtensionLocales } from "./i18n";
import {
  normalizeRuntimeExtensionLang,
  type RuntimeLocaleEntry
} from "./runtimeLocaleRegistry";

export interface RuntimeExtensionLocaleSyncOptions extends Pick<
  RuntimeExtensionLoadOptions,
  "baseUrl" | "fetchImpl"
> {
  /** 代次取消检查：卸载 / 重置后跳过词条写入，避免孤儿词条 */
  isCancelled?: () => boolean;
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

/**
 * 同步（替换）runtime 扩展词条：按清单 `locales` 逐个拉取 JSON 后原子替换该扩展词条。
 *
 * - 清单未声明 locales 时清空该扩展旧词条（热更新移除词条场景）；
 * - 任一语言拉取失败或注册冲突时只告警并保留旧词条（不撤销已加载扩展）；
 * - 取消 / 卸载后不写入任何词条。
 */
export async function syncRuntimeExtensionLocales(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLocaleSyncOptions = {}
): Promise<boolean> {
  const locales = manifest.locales ?? {};
  if (Object.keys(locales).length === 0) {
    if (options.isCancelled?.()) return false;
    replaceRuntimeExtensionLocales(manifest.id, []);
    return true;
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    console.warn(
      `[runtime-extensions] 当前环境缺少 fetch，跳过扩展词条加载：${manifest.id}`
    );
    return false;
  }
  const baseUrl = normalizeRuntimeExtensionBaseUrl(
    options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
  );
  const entries: RuntimeLocaleEntry[] = [];
  let failed = false;
  for (const [localeKey, relPath] of Object.entries(locales)) {
    if (options.isCancelled?.()) return false;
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
      entries.push({
        lang,
        messages: await fetchLocaleMessages(url, fetchImpl)
      });
    } catch (error) {
      failed = true;
      console.warn(
        `[runtime-extensions] 扩展 ${manifest.id} 的词条加载失败：${localeKey}`,
        error
      );
    }
  }
  if (failed || options.isCancelled?.()) return false;
  try {
    replaceRuntimeExtensionLocales(manifest.id, entries);
    return true;
  } catch (error) {
    console.warn(
      `[runtime-extensions] 扩展 ${manifest.id} 的词条注册失败：`,
      error
    );
    return false;
  }
}
