import {
  createLinkedAbortScope,
  raceWithCancellation
} from "@/sdk/plugin/runtimeAbort";
import {
  loadRuntimeExtension,
  unloadRuntimeExtension
} from "@/sdk/plugin/runtime";
import {
  createRuntimeExtensionCancelScope,
  resolveTimeoutMs,
  withTimeout
} from "@/sdk/plugin/runtimeLoader";
import type { RuntimeExtensionCancelScope } from "@/sdk/plugin/runtimeLoader";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  parseRuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionManifest
} from "@/sdk/plugin/runtimeManifest";
import { replaceRuntimeExtensionLocales } from "./i18n";
import { prepareRuntimeExtensionLocales } from "./runtimeExtensionLocales";

/**
 * runtime 扩展宿主接入。
 *
 * 默认开启：仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false" 时关闭；
 * 开启时拉取 `${baseUrl}/index.json`（形状 `{"extensions":[...]}`）并逐个加载；
 * 任一条失败只告警，不阻塞启动、不向顶层抛错。扩展加载采用「先预取并校验词条、
 * 再加载入口、最后原子替换词条」的顺序：词条预取失败时不加载扩展；提交后词条替换
 * 失败时回滚该扩展加载并告警，不留下缺词条或坏词条的半成品。
 * 重复调用只初始化一次（复用同一 Promise）。
 */
let initPromise: Promise<void> | null = null;

/**
 * runtime 扩展开关（宿主唯一判定入口）：
 * 默认开启，仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false"（忽略大小写与首尾空白）时关闭。
 */
export function isRuntimeExtensionsEnabled(
  env: Record<string, unknown> = import.meta.env
): boolean {
  const value = env.VITE_RUNTIME_EXTENSIONS;
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return true;
  const normalized = value.trim().toLowerCase();
  return normalized !== "0" && normalized !== "false";
}

function createExtensionList(payload: unknown): unknown[] | null {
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

function cancelledHostError(label: string): RuntimeExtensionError {
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.cancelled,
    `${label}已取消`
  );
}

interface StartupIndexResult {
  ok: boolean;
  status: number;
  payload?: unknown;
}

/** 拉取扩展索引（绑定取消作用域与单阶段超时，中止/取消时立即结束） */
async function requestStartupIndex(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
  scope: RuntimeExtensionCancelScope
): Promise<StartupIndexResult> {
  const abort = createLinkedAbortScope([scope.signal]);
  try {
    const request = fetchImpl(
      url,
      abort.signal ? { signal: abort.signal } : undefined
    );
    const response = await withTimeout(
      raceWithCancellation(request, scope.cancelled, () =>
        cancelledHostError(`拉取扩展索引 ${url}`)
      ),
      timeoutMs,
      `拉取扩展索引 ${url}`
    );
    if (!response.ok) return { ok: false, status: response.status };
    const payload: unknown = await withTimeout(
      raceWithCancellation(
        Promise.resolve(response.json()),
        scope.cancelled,
        () => cancelledHostError(`解析扩展索引 ${url}`)
      ),
      timeoutMs,
      `解析扩展索引 ${url}`
    );
    return { ok: true, status: response.status, payload };
  } catch (error) {
    abort.abort();
    throw error;
  } finally {
    abort.dispose();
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
  const scope = createRuntimeExtensionCancelScope(manifest.id, options.signal);
  const localeOptions = {
    ...options,
    baseUrl,
    isCancelled: scope.isCancelled,
    signal: scope.signal
  };
  try {
    const preparedLocales = await prepareRuntimeExtensionLocales(
      manifest,
      localeOptions
    );
    if (scope.isCancelled()) return;
    if (preparedLocales === null) {
      console.warn(
        `[runtime-extensions] 扩展词条加载失败，已跳过该扩展：${manifest.id}`
      );
      return;
    }
    const result = await loadRuntimeExtension(manifest, options);
    if (scope.isCancelled() || result.cancelled) return;
    if (!result.ok) {
      console.warn(
        `[runtime-extensions] 扩展加载失败：${result.id || "<unknown>"}` +
          `（${result.code ?? "unknown"}）${result.error ?? ""}`
      );
      return;
    }
    try {
      replaceRuntimeExtensionLocales(manifest.id, preparedLocales);
    } catch (error) {
      console.warn(
        `[runtime-extensions] 扩展 ${manifest.id} 的词条注册失败，已回滚该扩展加载：`,
        error
      );
      unloadRuntimeExtension(manifest.id);
    }
  } catch (error) {
    if (scope.isCancelled()) return;
    console.warn("[runtime-extensions] 扩展加载异常，已跳过：", error);
  } finally {
    scope.dispose();
  }
}

async function runInitRuntimeExtensions(
  options: RuntimeExtensionLoadOptions
): Promise<void> {
  const scope = createRuntimeExtensionCancelScope(undefined, options.signal);
  try {
    const baseUrl = normalizeRuntimeExtensionBaseUrl(
      options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
    );
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") {
      console.warn("[runtime-extensions] 当前环境缺少 fetch，跳过扩展加载");
      return;
    }
    const index = await requestStartupIndex(
      fetchImpl,
      `${baseUrl}/index.json`,
      resolveTimeoutMs(options.timeoutMs),
      scope
    );
    if (!index.ok) {
      console.warn(
        `[runtime-extensions] 拉取扩展索引失败：HTTP ${index.status}`
      );
      return;
    }
    const list = createExtensionList(index.payload);
    if (!list) {
      console.warn(
        "[runtime-extensions] 扩展索引格式非法：缺少 extensions 数组"
      );
      return;
    }
    for (const item of list) {
      if (scope.isCancelled()) return;
      await loadIndexedExtension(item, options, baseUrl);
    }
  } catch (error) {
    if (scope.isCancelled()) return;
    console.warn("[runtime-extensions] 初始化扩展失败：", error);
  } finally {
    scope.dispose();
  }
}

/** 初始化 runtime 扩展（默认开启，显式关闭时立即返回；开启时拉取索引并逐个加载，幂等） */
export function initRuntimeExtensions(
  options: RuntimeExtensionLoadOptions = {}
): Promise<void> {
  if (!isRuntimeExtensionsEnabled()) {
    return Promise.resolve();
  }
  if (!initPromise) initPromise = runInitRuntimeExtensions(options);
  return initPromise;
}

/** 测试辅助：重置初始化幂等标记（不卸载已加载扩展） */
export function resetRuntimeExtensionsHost(): void {
  initPromise = null;
}
