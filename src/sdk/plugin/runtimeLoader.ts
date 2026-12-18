import type { ExtensionDefinition } from "./extension";
import {
  PLUGIN_SDK_VERSION,
  defineExtension,
  getExtension,
  registerExtension,
  unregisterExtension
} from "./extension";
import { createLinkedAbortScope, raceWithCancellation } from "./runtimeAbort";
import { sha256Hex } from "./runtimeChecksum";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  resolveRuntimeExtensionAssetUrl,
  runtimeExtensionChecksumCoverageError
} from "./runtimeManifest";
import type {
  LoadedRuntimeExtension,
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest
} from "./runtimeManifest";
import {
  getLoadedRuntimeExtension,
  getRuntimeExtensionStyleOptions,
  setLoadedRuntimeExtension
} from "./runtimeRegistry";
import {
  injectRuntimeExtensionStyle,
  removeRuntimeExtensionStyles
} from "./runtimeStyles";
import {
  DEFAULT_RUNTIME_EXTENSION_HOST_VERSION,
  satisfiesVersionRange
} from "./runtimeVersion";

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

/** 默认单阶段超时（毫秒） */
export const DEFAULT_RUNTIME_EXTENSION_TIMEOUT_MS = 15000;

interface ManifestUrls {
  entryUrl: string;
  styleUrls: string[];
  fileUrls: Record<string, string>;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function toRuntimeError(
  error: unknown,
  fallbackCode: RuntimeExtensionError["code"]
): RuntimeExtensionError {
  if (error instanceof RuntimeExtensionError) return error;
  return new RuntimeExtensionError(fallbackCode, messageOf(error));
}

export function failureResult(
  id: string,
  version: string,
  error: RuntimeExtensionError
): RuntimeExtensionLoadResult {
  const result: RuntimeExtensionLoadResult = {
    ok: false,
    id,
    version,
    code: error.code,
    error: error.message
  };
  if (error.code === RUNTIME_EXTENSION_ERROR_CODES.cancelled) {
    result.cancelled = true;
  }
  return result;
}

/** 构造取消结果（卸载 / 重置使其在途或排队操作失效） */
export function cancelledResult(
  id: string,
  version: string
): RuntimeExtensionLoadResult {
  return failureResult(
    id,
    version,
    new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.cancelled,
      `扩展操作已取消：${id}（卸载或重置使其失效）`
    )
  );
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

export function withTimeout<T>(
  task: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(
        new RuntimeExtensionError(
          RUNTIME_EXTENSION_ERROR_CODES.timeout,
          `${label}超时（${timeoutMs}ms）`
        )
      );
    }, timeoutMs);
  });
  return Promise.race([task, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

function defaultLoadModule(url: string): Promise<{ default?: unknown }> {
  return import(/* @vite-ignore */ url);
}

function resolveManifestUrls(
  manifest: RuntimeExtensionManifest,
  baseUrl: string
): ManifestUrls {
  const { id, version } = manifest;
  const entryUrl = resolveRuntimeExtensionAssetUrl(
    baseUrl,
    id,
    version,
    manifest.entry
  );
  const styleUrls = (manifest.styles ?? []).map(rel =>
    resolveRuntimeExtensionAssetUrl(baseUrl, id, version, rel)
  );
  for (const rel of Object.values(manifest.locales ?? {})) {
    resolveRuntimeExtensionAssetUrl(baseUrl, id, version, rel);
  }
  const fileUrls: Record<string, string> = {};
  for (const rel of Object.keys(manifest.files ?? {})) {
    fileUrls[rel] = resolveRuntimeExtensionAssetUrl(baseUrl, id, version, rel);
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
): Promise<void> {
  const files = manifest.files ?? {};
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
  }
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

function validateLoadedDefinition(
  manifest: RuntimeExtensionManifest,
  rawDefault: unknown
): ExtensionDefinition {
  if (rawDefault === undefined || rawDefault === null) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidDefinition,
      "扩展入口模块缺少默认导出"
    );
  }
  let definition: ExtensionDefinition;
  try {
    definition = defineExtension(rawDefault as ExtensionDefinition);
  } catch (error) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidDefinition,
      `扩展入口导出定义非法：${messageOf(error)}`
    );
  }
  if (definition.id !== manifest.id) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidDefinition,
      `扩展入口定义 id 与清单不一致：${definition.id} ≠ ${manifest.id}`
    );
  }
  if (
    definition.version !== undefined &&
    definition.version !== manifest.version
  ) {
    throw new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.invalidDefinition,
      `扩展入口定义 version 与清单不一致：${definition.version} ≠ ${manifest.version}`
    );
  }
  return definition;
}

function restoreOldRegistration(
  id: string,
  old: LoadedRuntimeExtension | undefined
): void {
  unregisterExtension(id);
  if (!old) return;
  try {
    registerExtension(old.definition);
  } catch {
    // 旧定义此前已通过校验，恢复失败时保持未注册状态而非向顶层抛错
  }
}

function swapRuntimeStyles(
  id: string,
  newStyleUrls: readonly string[],
  old: LoadedRuntimeExtension | undefined,
  options: RuntimeExtensionLoadOptions
): RuntimeExtensionError | null {
  const oldStyleUrls = old?.styleUrls ?? [];
  const oldOptions = old ? (getRuntimeExtensionStyleOptions(id) ?? {}) : {};
  const applied: string[] = [];
  try {
    for (const url of newStyleUrls) {
      if (oldStyleUrls.includes(url)) continue;
      injectRuntimeExtensionStyle(url, id, options);
      applied.push(url);
    }
  } catch (error) {
    removeRuntimeExtensionStyles(applied, id, options);
    return new RuntimeExtensionError(
      RUNTIME_EXTENSION_ERROR_CODES.registrationConflict,
      `扩展样式注入失败：${messageOf(error)}`
    );
  }
  const removed = oldStyleUrls.filter(url => !newStyleUrls.includes(url));
  removeRuntimeExtensionStyles(removed, id, oldOptions);
  return null;
}

function commitLoadedRuntimeExtension(
  manifest: RuntimeExtensionManifest,
  definition: ExtensionDefinition,
  styleUrls: readonly string[],
  options: RuntimeExtensionLoadOptions
): RuntimeExtensionLoadResult {
  const { id, version } = manifest;
  const old = getLoadedRuntimeExtension(id);
  if (old) {
    unregisterExtension(id);
  } else if (getExtension(id)) {
    return failureResult(
      id,
      version,
      new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.registrationConflict,
        `扩展 id 已注册：${id}`
      )
    );
  }
  try {
    registerExtension(definition);
  } catch (error) {
    restoreOldRegistration(id, old);
    return failureResult(
      id,
      version,
      new RuntimeExtensionError(
        RUNTIME_EXTENSION_ERROR_CODES.registrationConflict,
        `扩展注册失败：${messageOf(error)}`
      )
    );
  }
  const styleError = swapRuntimeStyles(id, styleUrls, old, options);
  if (styleError) {
    restoreOldRegistration(id, old);
    return failureResult(id, version, styleError);
  }
  setLoadedRuntimeExtension(
    { id, version, manifest, definition, styleUrls: [...styleUrls] },
    options
  );
  return { ok: true, id, version, definition };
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
    await verifyManifestChecksums(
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
  const loadModule = options.loadModule ?? defaultLoadModule;
  const loadedModule = await loadExtensionModule(
    urls.entryUrl,
    loadModule,
    timeoutMs,
    isCancelled,
    cancelledPromise
  );
  if (isCancelled?.()) return cancelled();
  const definition = validateLoadedDefinition(manifest, loadedModule?.default);
  if (isCancelled?.()) return cancelled();
  return commitLoadedRuntimeExtension(
    manifest,
    definition,
    urls.styleUrls,
    options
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
