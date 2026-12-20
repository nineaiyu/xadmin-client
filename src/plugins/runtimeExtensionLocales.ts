import {
  abortSignalPromise,
  createLinkedAbortScope,
  raceWithCancellation
} from "@/sdk/plugin/runtimeAbort";
import { withTimeout } from "@/sdk/plugin/runtimeTimeout";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  resolveRuntimeExtensionAssetUrl,
  withRuntimeExtensionContentHash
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

/** 词条 JSON 拉取默认单阶段超时（毫秒） */
export const DEFAULT_RUNTIME_EXTENSION_LOCALE_TIMEOUT_MS = 5000;

export interface RuntimeExtensionLocaleSyncOptions extends Pick<
  RuntimeExtensionLoadOptions,
  "baseUrl" | "fetchImpl" | "timeoutMs" | "signal"
> {
  /** 代次取消检查：卸载 / 重置后跳过词条写入，避免孤儿词条 */
  isCancelled?: () => boolean;
}

function resolveLocaleTimeoutMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_RUNTIME_EXTENSION_LOCALE_TIMEOUT_MS;
  if (!Number.isFinite(value) || value < 0) {
    return DEFAULT_RUNTIME_EXTENSION_LOCALE_TIMEOUT_MS;
  }
  return value;
}

function cancelledLocaleError(message: string): RuntimeExtensionError {
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.cancelled,
    message
  );
}

/** 读取词条 JSON 响应并校验为普通对象（支持取消中止与单阶段超时） */
async function fetchLocaleMessages(
  url: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const abort = createLinkedAbortScope([signal]);
  const cancelled = abortSignalPromise(signal);
  try {
    const request = fetchImpl(
      url,
      abort.signal ? { signal: abort.signal } : undefined
    );
    const response = await withTimeout(
      raceWithCancellation(request, cancelled, () =>
        cancelledLocaleError(`拉取扩展词条已取消：${url}`)
      ),
      timeoutMs,
      `拉取扩展词条 ${url}`
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload: unknown = await withTimeout(
      raceWithCancellation(Promise.resolve(response.json()), cancelled, () =>
        cancelledLocaleError(`解析扩展词条已取消：${url}`)
      ),
      timeoutMs,
      `解析扩展词条 ${url}`
    );
    if (
      typeof payload !== "object" ||
      payload === null ||
      Array.isArray(payload)
    ) {
      throw new Error("词条响应必须是 JSON 对象");
    }
    return Object.fromEntries(Object.entries(payload));
  } catch (error) {
    abort.abort();
    throw error;
  } finally {
    abort.dispose();
  }
}

/**
 * 预先拉取并校验 runtime 扩展词条 JSON（不写注册表，可安全失败）。
 *
 * 成功返回按清单 `locales` 解析出的全部词条；清单未声明 locales 返回空数组。
 * 任一语言拉取 / 解析失败时只告警并返回 null；取消时同样返回 null
 * （调用方用 isCancelled 区分取消与失败）。
 */
export async function prepareRuntimeExtensionLocales(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLocaleSyncOptions = {}
): Promise<RuntimeLocaleEntry[] | null> {
  const isCancelled = () =>
    options.isCancelled?.() === true || options.signal?.aborted === true;
  const locales = manifest.locales ?? {};
  if (Object.keys(locales).length === 0) {
    return isCancelled() ? null : [];
  }
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    console.warn(
      `[runtime-extensions] 当前环境缺少 fetch，跳过扩展词条加载：${manifest.id}`
    );
    return null;
  }
  const baseUrl = normalizeRuntimeExtensionBaseUrl(
    options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
  );
  const timeoutMs = resolveLocaleTimeoutMs(options.timeoutMs);
  const entries: RuntimeLocaleEntry[] = [];
  let failed = false;
  for (const [localeKey, relPath] of Object.entries(locales)) {
    if (isCancelled()) return null;
    try {
      const lang = normalizeRuntimeExtensionLang(localeKey);
      if (!lang) {
        console.warn(
          `[runtime-extensions] 扩展 ${manifest.id} 的词条语言不受支持：${localeKey}`
        );
        continue;
      }
      const url = withRuntimeExtensionContentHash(
        resolveRuntimeExtensionAssetUrl(
          baseUrl,
          manifest.id,
          manifest.version,
          relPath
        ),
        manifest.files?.[relPath]
      );
      entries.push({
        lang,
        messages: await fetchLocaleMessages(
          url,
          fetchImpl,
          timeoutMs,
          options.signal
        )
      });
    } catch (error) {
      if (isCancelled()) return null;
      failed = true;
      const code =
        error instanceof RuntimeExtensionError ? `（${error.code}）` : "";
      console.warn(
        `[runtime-extensions] 扩展 ${manifest.id} 的词条加载失败：${localeKey}${code}`,
        error
      );
    }
  }
  if (failed || isCancelled()) return null;
  return entries;
}

/**
 * 预先拉取并原子替换 runtime 扩展词条。
 *
 * - 清单未声明 locales 时清空该扩展旧词条（热更新移除词条场景）；
 * - 任一语言拉取失败 / 超时或注册冲突时只告警并保留旧词条（不撤销已加载扩展）；
 * - 取消 / 卸载后中止在途请求并返回 false，不写入任何词条（不打印错误）。
 */
export async function syncRuntimeExtensionLocales(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLocaleSyncOptions = {}
): Promise<boolean> {
  const entries = await prepareRuntimeExtensionLocales(manifest, options);
  if (entries === null) return false;
  const isCancelled = () =>
    options.isCancelled?.() === true || options.signal?.aborted === true;
  if (isCancelled()) return false;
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
