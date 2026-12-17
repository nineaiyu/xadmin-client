import type { ExtensionDefinition } from "./extension";
import {
  PLUGIN_SDK_VERSION,
  defineExtension,
  getExtension,
  registerExtension,
  unregisterExtension
} from "./extension";
import { sha256Hex } from "./runtimeChecksum";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  resolveRuntimeExtensionAssetUrl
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

/**
 * 扩展操作代次：每个 id 的代次在卸载时递增，全局代次在重置时递增。
 * 任务在入队时捕获代次，执行前 / 提交前 / 返回前校验；代次过期即视为已取消，
 * 丢弃结果且不注册、不写样式、不写已加载表。
 */
let globalEpoch = 0;
const epochById = new Map<string, number>();

export interface RuntimeExtensionTaskContext {
  id: string;
  /** 代次是否已过期（卸载 / 重置发生在入队之后） */
  isCancelled: () => boolean;
}

function createTaskContext(id: string): RuntimeExtensionTaskContext {
  const idEpoch = epochById.get(id) ?? 0;
  const capturedGlobal = globalEpoch;
  return {
    id,
    isCancelled: () =>
      capturedGlobal !== globalEpoch || (epochById.get(id) ?? 0) !== idEpoch
  };
}

/** 使指定 id 此前入队 / 在途的加载与重载失效（卸载时调用） */
export function cancelRuntimeExtensionOperations(id: string): void {
  epochById.set(id, (epochById.get(id) ?? 0) + 1);
}

/** 使全部 id 此前入队 / 在途的加载与重载失效（重置时调用） */
export function cancelAllRuntimeExtensionOperations(): void {
  globalEpoch += 1;
}

/** 同 id 的加载 / 重载任务串行队列：避免并发切换互相覆盖产生脏状态 */
const pendingTasks = new Map<string, Promise<void>>();

export function enqueueRuntimeExtensionTask<T>(
  id: string,
  task: (context: RuntimeExtensionTaskContext) => Promise<T>
): Promise<T> {
  const context = createTaskContext(id);
  const execute = () => task(context);
  const previous = pendingTasks.get(id) ?? Promise.resolve();
  const run = previous.then(execute, execute);
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  pendingTasks.set(id, tail);
  void tail.finally(() => {
    if (pendingTasks.get(id) === tail) pendingTasks.delete(id);
  });
  return run;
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

async function fetchResourceBytes(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number
): Promise<Uint8Array> {
  const controller =
    typeof AbortController === "function" ? new AbortController() : undefined;
  const request = fetchImpl(
    url,
    controller ? { signal: controller.signal } : undefined
  );
  try {
    const response = await withTimeout(
      request,
      timeoutMs,
      `拉取扩展资源 ${url}`
    );
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const buffer = await withTimeout(
      response.arrayBuffer(),
      timeoutMs,
      `读取扩展资源 ${url}`
    );
    return new Uint8Array(buffer);
  } catch (error) {
    controller?.abort();
    throw error;
  }
}

async function verifyManifestChecksums(
  manifest: RuntimeExtensionManifest,
  fileUrls: Record<string, string>,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<void> {
  const files = manifest.files ?? {};
  for (const relPath of Object.keys(files).sort()) {
    const expected = files[relPath].toLowerCase();
    let bytes: Uint8Array;
    try {
      bytes = await fetchResourceBytes(fetchImpl, fileUrls[relPath], timeoutMs);
    } catch (error) {
      if (
        error instanceof RuntimeExtensionError &&
        error.code === RUNTIME_EXTENSION_ERROR_CODES.timeout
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
  timeoutMs: number
): Promise<{ default?: unknown }> {
  try {
    return await withTimeout(
      loadModule(entryUrl),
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
  isCancelled?: () => boolean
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
  const hasFiles = Object.keys(manifest.files ?? {}).length > 0;
  if (hasFiles && options.verifyChecksums !== false) {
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
      timeoutMs
    );
    if (isCancelled?.()) return cancelled();
  }
  const loadModule = options.loadModule ?? defaultLoadModule;
  const loadedModule = await loadExtensionModule(
    urls.entryUrl,
    loadModule,
    timeoutMs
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
  isCancelled?: () => boolean
): Promise<RuntimeExtensionLoadResult> {
  return performLoad(manifest, options, isCancelled);
}
