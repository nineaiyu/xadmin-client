import { PLUGIN_SDK_VERSION } from "./extension";
import { createLinkedAbortScope, raceWithCancellation } from "./runtimeAbort";
import { sha256Hex } from "./runtimeChecksum";
import {
  commitLoadedRuntimeExtension,
  validateLoadedDefinition
} from "./runtimeCommit";
import {
  restoreExtensionPointsByOwner,
  unregisterExtensionPointsByOwner
} from "./extensionPoints";
import {
  blocksBlobFallback,
  cacheVerifiedEntryModule,
  cachedVerifiedEntryModule,
  createVerifiedEntryBlobUrl,
  revokeVerifiedEntryBlobUrl,
  warnBlobFallbackOnce
} from "./runtimeEntryExecution";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  resolveRuntimeExtensionAssetUrl,
  runtimeExtensionChecksumCoverageError,
  withRuntimeExtensionContentHash
} from "./runtimeManifest";
import type {
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest
} from "./runtimeManifest";
import { getLoadedRuntimeExtension } from "./runtimeRegistry";
import { cancelledResult, failureResult, messageOf } from "./runtimeResult";
import { withTimeout } from "./runtimeTimeout";
import {
  DEFAULT_RUNTIME_EXTENSION_HOST_VERSION,
  satisfiesVersionRange
} from "./runtimeVersion";

// 结果构造与错误归一已按职责移入 `runtimeResult`；这里同源再导出，
// 外部沿用 `runtimeLoader` 的既有导入路径。
export {
  cancelledResult,
  failureResult,
  messageOf,
  toRuntimeError
} from "./runtimeResult";
export {
  cancelAllRuntimeExtensionOperations,
  cancelRuntimeExtensionOperations,
  createRuntimeExtensionCancelScope,
  enqueueRuntimeExtensionTask
} from "./runtimeCancellation";
export type {
  RuntimeExtensionCancelScope,
  RuntimeExtensionTaskContext
} from "./runtimeCancellation";
export { withTimeout } from "./runtimeTimeout";

/** 默认单阶段超时（毫秒） */
export const DEFAULT_RUNTIME_EXTENSION_TIMEOUT_MS = 15000;

interface ManifestUrls {
  entryUrl: string;
  styleUrls: string[];
  fileUrls: Record<string, string>;
}

export function peekManifestString(
  raw: unknown,
  key: "id" | "version"
): string {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return "";
  const value: unknown = Reflect.get(raw, key);
  return typeof value === "string" ? value : "";
}

export function resolveTimeoutMs(value: number | undefined): number {
  if (value === undefined) return DEFAULT_RUNTIME_EXTENSION_TIMEOUT_MS;
  if (!Number.isFinite(value) || value < 0) {
    return DEFAULT_RUNTIME_EXTENSION_TIMEOUT_MS;
  }
  return value;
}

function defaultLoadModule(url: string): Promise<{ default?: unknown }> {
  return import(/* @vite-ignore */ url);
}

/**
 * 入口资源 URL：清单为入口提供了 SHA-256 时带内容哈希查询串
 * （`entry.js?v=<sha256 前 16 位>`），校验和拉取以此地址取字节；
 * 入口执行优先用校验过的响应字节构造 blob URL（见 `runtimeEntryExecution`），
 * 回退时导入同一地址——内容变化即 URL 变化，既绕开浏览器模块映射的旧实例，
 * 也不会被一年期 immutable 缓存挡住。
 */
function resolveEntryUrl(
  manifest: RuntimeExtensionManifest,
  baseUrl: string
): string {
  return withRuntimeExtensionContentHash(
    resolveRuntimeExtensionAssetUrl(
      baseUrl,
      manifest.id,
      manifest.version,
      manifest.entry
    ),
    manifest.files?.[manifest.entry]
  );
}

/** 资产 URL：清单为对应文件提供 SHA-256 时追加内容哈希查询串（缺项保持原地址） */
function resolveHashedAssetUrl(
  manifest: RuntimeExtensionManifest,
  baseUrl: string,
  relPath: string
): string {
  return withRuntimeExtensionContentHash(
    resolveRuntimeExtensionAssetUrl(
      baseUrl,
      manifest.id,
      manifest.version,
      relPath
    ),
    manifest.files?.[relPath]
  );
}

function resolveManifestUrls(
  manifest: RuntimeExtensionManifest,
  baseUrl: string
): ManifestUrls {
  const { entry } = manifest;
  const entryUrl = resolveEntryUrl(manifest, baseUrl);
  const styleUrls = (manifest.styles ?? []).map(rel =>
    resolveHashedAssetUrl(manifest, baseUrl, rel)
  );
  for (const rel of Object.values(manifest.locales ?? {})) {
    resolveHashedAssetUrl(manifest, baseUrl, rel);
  }
  const fileUrls: Record<string, string> = {};
  for (const rel of Object.keys(manifest.files ?? {})) {
    fileUrls[rel] =
      rel === entry ? entryUrl : resolveHashedAssetUrl(manifest, baseUrl, rel);
  }
  return { entryUrl, styleUrls, fileUrls };
}

function cancelledError(message: string): RuntimeExtensionError {
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.cancelled,
    message
  );
}

async function fetchResourceBytes(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
  signal?: AbortSignal,
  cancelled?: Promise<void>
): Promise<Uint8Array> {
  const abort = createLinkedAbortScope([signal]);
  try {
    const request = fetchImpl(
      url,
      abort.signal ? { signal: abort.signal } : undefined
    );
    const response = await withTimeout(
      raceWithCancellation(request, cancelled, () =>
        cancelledError(`拉取扩展资源已取消：${url}`)
      ),
      timeoutMs,
      `拉取扩展资源 ${url}`
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await withTimeout(
      raceWithCancellation(
        Promise.resolve(response.arrayBuffer()),
        cancelled,
        () => cancelledError(`读取扩展资源已取消：${url}`)
      ),
      timeoutMs,
      `读取扩展资源 ${url}`
    );
    return new Uint8Array(buffer);
  } catch (error) {
    abort.abort();
    throw error;
  } finally {
    abort.dispose();
  }
}

async function verifyManifestChecksums(
  manifest: RuntimeExtensionManifest,
  fileUrls: Record<string, string>,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  signal?: AbortSignal,
  cancelled?: Promise<void>,
  isCancelled?: () => boolean
): Promise<Uint8Array | undefined> {
  const files = manifest.files ?? {};
  let entryBytes: Uint8Array | undefined;
  for (const relPath of Object.keys(files).sort()) {
    const expected = files[relPath].toLowerCase();
    let bytes: Uint8Array;
    try {
      bytes = await fetchResourceBytes(
        fetchImpl,
        fileUrls[relPath],
        timeoutMs,
        signal,
        cancelled
      );
    } catch (error) {
      if (isCancelled?.()) {
        throw cancelledError(`扩展文件校验已取消：${relPath}`);
      }
      if (
        error instanceof RuntimeExtensionError &&
        (error.code === RUNTIME_EXTENSION_ERROR_CODES.timeout ||
          error.code === RUNTIME_EXTENSION_ERROR_CODES.cancelled)
      ) {
        throw error;
      }
      throw new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch,
        `扩展文件校验失败：${relPath}（${messageOf(error)}）`
      );
    }
    if (sha256Hex(bytes) !== expected) {
      throw new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch,
        `扩展文件校验和不匹配：${relPath}`
      );
    }
    if (relPath === manifest.entry) entryBytes = bytes;
  }
  return entryBytes;
}

async function loadExtensionModule(
  entryUrl: string,
  loadModule: (url: string) => Promise<{ default?: unknown }>,
  timeoutMs: number,
  isCancelled?: () => boolean,
  cancelled?: Promise<void>
): Promise<{ default?: unknown }> {
  try {
    if (isCancelled?.()) {
      throw cancelledError(`扩展入口动态加载已取消：${entryUrl}`);
    }
    const loading = Promise.resolve(loadModule(entryUrl));
    const guarded = raceWithCancellation(loading, cancelled, () =>
      cancelledError(`动态加载扩展入口已取消：${entryUrl}`)
    );
    return await withTimeout(
      guarded,
      timeoutMs,
      `动态加载扩展入口 ${entryUrl}`
    );
  } catch (error) {
    if (error instanceof RuntimeExtensionError) throw error;
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed,
      `扩展入口动态加载失败：${messageOf(error)}`
    );
  }
}

/**
 * 加载入口模块：有校验通过的入口响应字节时，优先以这些字节构造 blob URL 执行
 * （执行字节即校验字节）；blob 导入失败（如 CSP 禁止 `blob:`）回退入口 URL 导入。
 * 同入口 URL 复用已校验模块（对齐浏览器模块映射：同 URL 不重复求值）。
 */
async function loadEntryModule(
  entryUrl: string,
  entryBytes: Uint8Array | undefined,
  loadModule: (url: string) => Promise<{ default?: unknown }>,
  timeoutMs: number,
  isCancelled?: () => boolean,
  cancelled?: Promise<void>
): Promise<{ default?: unknown }> {
  if (entryBytes !== undefined) {
    const cached = cachedVerifiedEntryModule(entryUrl);
    if (cached !== undefined) {
      if (isCancelled?.()) {
        throw cancelledError(`扩展入口动态加载已取消：${entryUrl}`);
      }
      return cached;
    }
  }
  const blobUrl = entryBytes ? createVerifiedEntryBlobUrl(entryBytes) : null;
  if (blobUrl === null) {
    const loaded = await loadExtensionModule(
      entryUrl,
      loadModule,
      timeoutMs,
      isCancelled,
      cancelled
    );
    if (entryBytes !== undefined) cacheVerifiedEntryModule(entryUrl, loaded);
    return loaded;
  }
  try {
    const loaded = await loadExtensionModule(
      blobUrl,
      loadModule,
      timeoutMs,
      isCancelled,
      cancelled
    );
    cacheVerifiedEntryModule(entryUrl, loaded);
    return loaded;
  } catch (error) {
    if (blocksBlobFallback(error)) throw error;
    warnBlobFallbackOnce(
      "load-failed",
      `入口经 blob URL 动态导入失败（${messageOf(error)}），已回退为入口 URL 动态导入`
    );
  } finally {
    revokeVerifiedEntryBlobUrl(blobUrl);
  }
  const loaded = await loadExtensionModule(
    entryUrl,
    loadModule,
    timeoutMs,
    isCancelled,
    cancelled
  );
  cacheVerifiedEntryModule(entryUrl, loaded);
  return loaded;
}

/**
 * 动态加载入口并提交。同 id 重载且入口 URL 变化时，入口模块会重新求值并在求值期
 * 再次注册扩展点：先摘除旧版本拥有的扩展点定义，新入口未成功提交（失败 / 取消 /
 * 注册冲突）时恢复旧定义。入口 URL（含内容哈希）未变时复用已校验入口模块、
 * 不会重新求值，旧扩展点定义必须保留，因而不摘除。
 */
async function loadAndCommitEntry(
  manifest: RuntimeExtensionManifest,
  urls: ManifestUrls,
  baseUrl: string,
  options: RuntimeExtensionLoadOptions,
  loadModule: NonNullable<RuntimeExtensionLoadOptions["loadModule"]>,
  timeoutMs: number,
  entryBytes: Uint8Array | undefined,
  isCancelled?: () => boolean,
  cancelledPromise?: Promise<void>
): Promise<RuntimeExtensionLoadResult> {
  const { id, version } = manifest;
  const previous = getLoadedRuntimeExtension(id);
  const entryChanged =
    previous !== undefined &&
    urls.entryUrl !== resolveEntryUrl(previous.manifest, baseUrl);
  const detachedPoints = entryChanged
    ? unregisterExtensionPointsByOwner(id)
    : [];
  const settle = (committed: boolean): void => {
    if (!committed && detachedPoints.length > 0) {
      restoreExtensionPointsByOwner(id, detachedPoints);
    }
  };
  try {
    const loadedModule = await loadEntryModule(
      urls.entryUrl,
      entryBytes,
      loadModule,
      timeoutMs,
      isCancelled,
      cancelledPromise
    );
    if (isCancelled?.()) {
      settle(false);
      return cancelledResult(id, version);
    }
    const definition = validateLoadedDefinition(
      manifest,
      loadedModule?.default
    );
    if (isCancelled?.()) {
      settle(false);
      return cancelledResult(id, version);
    }
    const result = commitLoadedRuntimeExtension(
      manifest,
      definition,
      urls.styleUrls,
      options
    );
    settle(result.ok);
    return result;
  } catch (error) {
    settle(false);
    throw error;
  }
}

async function performLoad(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLoadOptions,
  isCancelled?: () => boolean,
  signal?: AbortSignal,
  cancelledPromise?: Promise<void>
): Promise<RuntimeExtensionLoadResult> {
  const cancelled = () => cancelledResult(manifest.id, manifest.version);
  if (isCancelled?.()) return cancelled();
  const hostVersion =
    options.hostVersion ?? DEFAULT_RUNTIME_EXTENSION_HOST_VERSION;
  const sdkVersion = options.sdkVersion ?? PLUGIN_SDK_VERSION;
  if (
    !satisfiesVersionRange(hostVersion, manifest.host) ||
    !satisfiesVersionRange(sdkVersion, manifest.sdk)
  ) {
    return failureResult(
      manifest.id,
      manifest.version,
      new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.incompatibleVersion,
        `扩展与宿主不兼容：host=${hostVersion}（要求 ${manifest.host || "*"}），` +
          `sdk=${sdkVersion}（要求 ${manifest.sdk || "*"}）`
      )
    );
  }
  const baseUrl = normalizeRuntimeExtensionBaseUrl(
    options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
  );
  const urls = resolveManifestUrls(manifest, baseUrl);
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  let entryBytes: Uint8Array | undefined;
  if (options.verifyChecksums !== false) {
    const coverageError = runtimeExtensionChecksumCoverageError(manifest);
    if (coverageError) {
      return failureResult(manifest.id, manifest.version, coverageError);
    }
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") {
      throw new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch,
        "当前环境缺少 fetch，无法校验扩展文件校验和"
      );
    }
    entryBytes = await verifyManifestChecksums(
      manifest,
      urls.fileUrls,
      fetchImpl,
      timeoutMs,
      signal,
      cancelledPromise,
      isCancelled
    );
    if (isCancelled?.()) return cancelled();
  }
  return loadAndCommitEntry(
    manifest,
    urls,
    baseUrl,
    options,
    options.loadModule ?? defaultLoadModule,
    timeoutMs,
    entryBytes,
    isCancelled,
    cancelledPromise
  );
}

export async function performRuntimeExtensionLoad(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLoadOptions,
  isCancelled?: () => boolean,
  signal?: AbortSignal,
  cancelledPromise?: Promise<void>
): Promise<RuntimeExtensionLoadResult> {
  return performLoad(manifest, options, isCancelled, signal, cancelledPromise);
}
