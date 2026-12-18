import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RUNTIME_EXTENSION_ID_PATTERN,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  parseRuntimeExtensionManifest
} from "./runtimeManifest";
import { createLinkedAbortScope, raceWithCancellation } from "./runtimeAbort";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest
} from "./runtimeManifest";
import {
  cancelledResult,
  enqueueRuntimeExtensionTask,
  failureResult,
  messageOf,
  peekManifestString,
  performRuntimeExtensionLoad,
  resolveTimeoutMs,
  toRuntimeError,
  withTimeout
} from "./runtimeLoader";
import { prepareRuntimeExtensionLocales } from "@/plugins/runtimeExtensionLocales";
import { replaceRuntimeExtensionLocales } from "@/plugins/i18n";

/** 热重载选项：缺省从 `${baseUrl}/index.json` 重新拉取目标扩展最新清单 */
export interface RuntimeExtensionReloadOptions extends RuntimeExtensionLoadOptions {
  /** 已知目标清单时直接使用（跳过 index.json 拉取，仍走完整校验与加载） */
  manifest?: RuntimeExtensionManifest;
}

const VERSION_COMPARE_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function compareRuntimeVersions(a: string, b: string): number {
  const left = VERSION_COMPARE_PATTERN.exec(a);
  const right = VERSION_COMPARE_PATTERN.exec(b);
  if (!left || !right) return a.localeCompare(b);
  for (let index = 1; index <= 3; index += 1) {
    const diff = Number(left[index]) - Number(right[index]);
    if (diff !== 0) return diff;
  }
  const leftPre = left[4];
  const rightPre = right[4];
  if (leftPre === rightPre) return 0;
  if (leftPre === undefined) return 1;
  if (rightPre === undefined) return -1;
  return leftPre.localeCompare(rightPre);
}

function cancelledIndexError(message: string): RuntimeExtensionError {
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.cancelled,
    message
  );
}

async function fetchExtensionIndexPayload(
  baseUrl: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
  cancelled?: Promise<void>
): Promise<unknown> {
  const url = `${baseUrl}/index.json`;
  const abort = createLinkedAbortScope([signal]);
  try {
    const request = fetchImpl(
      url,
      abort.signal ? { signal: abort.signal } : undefined
    );
    const response = await withTimeout(
      raceWithCancellation(request, cancelled, () =>
        cancelledIndexError(`拉取扩展索引已取消：${url}`)
      ),
      timeoutMs,
      `拉取扩展索引 ${url}`
    );
    if (!response.ok) {
      throw new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
        `拉取扩展索引失败：HTTP ${response.status}`
      );
    }
    try {
      return await withTimeout(
        raceWithCancellation(Promise.resolve(response.json()), cancelled, () =>
          cancelledIndexError(`解析扩展索引已取消：${url}`)
        ),
        timeoutMs,
        `解析扩展索引 ${url}`
      );
    } catch (error) {
      if (
        error instanceof RuntimeExtensionError &&
        (error.code === RUNTIME_EXTENSION_ERROR_CODES.timeout ||
          error.code === RUNTIME_EXTENSION_ERROR_CODES.cancelled)
      ) {
        throw error;
      }
      throw new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
        `扩展索引不合法：${messageOf(error)}`
      );
    }
  } catch (error) {
    abort.abort();
    if (error instanceof RuntimeExtensionError) throw error;
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
      `拉取扩展索引失败：${messageOf(error)}`
    );
  } finally {
    abort.dispose();
  }
}

function readExtensionIndexEntries(payload: unknown): unknown[] {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
      "扩展索引不合法：响应必须是对象"
    );
  }
  const list: unknown = Reflect.get(payload, "extensions");
  if (!Array.isArray(list)) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
      "扩展索引不合法：缺少 extensions 数组"
    );
  }
  return list;
}

function pickLatestIndexedManifest(id: string, entries: unknown[]): unknown {
  const matches = entries.filter(item => peekManifestString(item, "id") === id);
  if (matches.length === 0) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
      `扩展索引中未找到扩展：${id}`
    );
  }
  if (matches.length === 1) return matches[0];
  return matches.reduce((latest, current) => {
    const currentVersion = peekManifestString(current, "version");
    const latestVersion = peekManifestString(latest, "version");
    return compareRuntimeVersions(currentVersion, latestVersion) > 0
      ? current
      : latest;
  });
}

async function resolveReloadManifest(
  id: string,
  options: RuntimeExtensionReloadOptions,
  signal?: AbortSignal,
  cancelled?: Promise<void>
): Promise<unknown> {
  if (options.manifest !== undefined) return options.manifest;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
      "当前环境缺少 fetch，无法拉取扩展清单"
    );
  }
  const baseUrl = normalizeRuntimeExtensionBaseUrl(
    options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
  );
  const payload = await fetchExtensionIndexPayload(
    baseUrl,
    fetchImpl,
    resolveTimeoutMs(options.timeoutMs),
    signal,
    cancelled
  );
  return pickLatestIndexedManifest(id, readExtensionIndexEntries(payload));
}

/**
 * 热重载 runtime 扩展：重新拉取清单与资源并校验加载，新版本完整成功后才替换旧版本；
 * 任一阶段失败返回 `{ ok: false, code, error }` 且旧版本保持 loaded 可继续使用。
 * 同 id 的加载 / 重载调用按到达顺序串行执行，避免并发切换产生脏状态。
 */
export async function reloadRuntimeExtension(
  id: string,
  options: RuntimeExtensionReloadOptions = {}
): Promise<RuntimeExtensionLoadResult> {
  const rawId = typeof id === "string" ? id : String(id ?? "");
  if (!RUNTIME_EXTENSION_ID_PATTERN.test(rawId)) {
    return failureResult(
      rawId,
      "",
      new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
        `扩展 id 不合法：${rawId}`
      )
    );
  }
  return enqueueRuntimeExtensionTask(
    rawId,
    async context => {
      let version = "";
      try {
        if (context.isCancelled()) return cancelledResult(rawId, version);
        const rawManifest = await resolveReloadManifest(
          rawId,
          options,
          context.signal,
          context.cancelled
        );
        version = peekManifestString(rawManifest, "version");
        if (context.isCancelled()) return cancelledResult(rawId, version);
        const parsed = parseRuntimeExtensionManifest(rawManifest);
        if (parsed.id !== rawId) {
          throw new RuntimeExtensionError(
            RUNTIME_EXTENSION_ERROR_CODES.invalidManifest,
            `扩展清单 id 与目标不一致：${parsed.id} ≠ ${rawId}`
          );
        }
        version = parsed.version;
        const preparedLocales = await prepareRuntimeExtensionLocales(parsed, {
          ...options,
          isCancelled: context.isCancelled,
          signal: context.signal
        });
        if (preparedLocales === null) {
          if (context.isCancelled()) return cancelledResult(rawId, version);
          return failureResult(
            rawId,
            version,
            new RuntimeExtensionError(
              RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
              `扩展词条加载失败：${parsed.id}（清单 locales 声明的词条未能拉取或校验）`
            )
          );
        }
        if (context.isCancelled()) return cancelledResult(rawId, version);
        const result = await performRuntimeExtensionLoad(
          parsed,
          options,
          context.isCancelled,
          context.signal,
          context.cancelled
        );
        if (!result.ok || context.isCancelled()) {
          return context.isCancelled()
            ? cancelledResult(rawId, version)
            : result;
        }
        try {
          replaceRuntimeExtensionLocales(parsed.id, preparedLocales);
        } catch (error) {
          console.warn(
            `[runtime-extensions] 扩展 ${parsed.id} 的词条注册失败（新版本已加载）：`,
            error
          );
          return { ...result, partial: true };
        }
        return context.isCancelled() ? cancelledResult(rawId, version) : result;
      } catch (error) {
        if (context.isCancelled()) return cancelledResult(rawId, version);
        return failureResult(
          rawId,
          version,
          toRuntimeError(error, RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed)
        );
      }
    },
    options.signal
  );
}
