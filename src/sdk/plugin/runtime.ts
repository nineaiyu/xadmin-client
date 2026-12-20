import { unregisterExtension } from "./extension";
import { unregisterExtensionPointsByOwner } from "./extensionPoints";
import { unregisterRuntimeExtensionLocales } from "./hostBridge";
import { resetEntryExecutionState } from "./runtimeEntryExecution";
import {
  cancelAllRuntimeExtensionOperations,
  cancelRuntimeExtensionOperations,
  cancelledResult,
  enqueueRuntimeExtensionTask,
  failureResult,
  peekManifestString,
  performRuntimeExtensionLoad,
  toRuntimeError
} from "./runtimeLoader";
import {
  RUNTIME_EXTENSION_ERROR_CODES,
  parseRuntimeExtensionManifest
} from "./runtimeManifest";
import type {
  LoadedRuntimeExtension,
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest
} from "./runtimeManifest";
import {
  clearLoadedRuntimeExtensions,
  deleteLoadedRuntimeExtension,
  getLoadedRuntimeExtension as getLoadedRuntimeExtensionEntry,
  getRuntimeExtensionStyleOptions,
  listLoadedRuntimeExtensions as listLoadedRuntimeExtensionEntries
} from "./runtimeRegistry";
import { removeRuntimeExtensionStyles } from "./runtimeStyles";

export {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RUNTIME_EXTENSION_ID_PATTERN,
  RUNTIME_EXTENSION_VERSION_PATTERN,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl,
  parseRuntimeExtensionManifest,
  resolveRuntimeExtensionAssetUrl
} from "./runtimeManifest";
export type {
  LoadedRuntimeExtension,
  RuntimeExtensionErrorCode,
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest,
  RuntimeExtensionSignature
} from "./runtimeManifest";
export { DEFAULT_RUNTIME_EXTENSION_TIMEOUT_MS } from "./runtimeLoader";
export { reloadRuntimeExtension } from "./runtimeReload";
export type { RuntimeExtensionReloadOptions } from "./runtimeReload";

/**
 * 加载 runtime 扩展：清单校验 → host/sdk 兼容 → URL 越界校验 → 校验和 →
 * 动态加载 → 定义校验 → 注册 / 样式注入（同 id 旧版本仅在新版本完整成功后才切换）。
 * 任何阶段失败都返回 `{ ok: false, code, error }`，不向顶层抛错，也不留下半成品状态。
 * 同 id 的加载 / 重载调用按到达顺序串行执行。
 */
export async function loadRuntimeExtension(
  manifest: RuntimeExtensionManifest,
  options: RuntimeExtensionLoadOptions = {}
): Promise<RuntimeExtensionLoadResult> {
  const rawId = peekManifestString(manifest, "id");
  const rawVersion = peekManifestString(manifest, "version");
  let parsed: RuntimeExtensionManifest;
  try {
    parsed = parseRuntimeExtensionManifest(manifest);
  } catch (error) {
    return failureResult(
      rawId,
      rawVersion,
      toRuntimeError(error, RUNTIME_EXTENSION_ERROR_CODES.invalidManifest)
    );
  }
  return enqueueRuntimeExtensionTask(
    parsed.id,
    async context => {
      if (context.isCancelled()) {
        return cancelledResult(parsed.id, parsed.version);
      }
      try {
        const result = await performRuntimeExtensionLoad(
          parsed,
          options,
          context.isCancelled,
          context.signal,
          context.cancelled
        );
        return context.isCancelled()
          ? cancelledResult(parsed.id, parsed.version)
          : result;
      } catch (error) {
        if (context.isCancelled()) {
          return cancelledResult(parsed.id, parsed.version);
        }
        return failureResult(
          parsed.id,
          parsed.version,
          toRuntimeError(error, RUNTIME_EXTENSION_ERROR_CODES.moduleLoadFailed)
        );
      }
    },
    options.signal
  );
}

/**
 * 卸载 runtime 扩展：使该 id 此前入队 / 在途的加载与重载失效（代次递增），
 * 并移除注册、该扩展入口注册的扩展点定义、runtime 词条、样式与已加载表条目（幂等）。
 */
export function unloadRuntimeExtension(id: string): void {
  cancelRuntimeExtensionOperations(id);
  unregisterRuntimeExtensionLocales(id);
  unregisterExtensionPointsByOwner(id);
  const entry = getLoadedRuntimeExtensionEntry(id);
  unregisterExtension(id);
  if (!entry) return;
  const options = getRuntimeExtensionStyleOptions(id) ?? {};
  removeRuntimeExtensionStyles(entry.styleUrls, id, options);
  deleteLoadedRuntimeExtension(id);
}

/** 按 id 查询已加载 runtime 扩展（返回副本）；未加载返回 undefined */
export function getLoadedRuntimeExtension(
  id: string
): LoadedRuntimeExtension | undefined {
  const entry = getLoadedRuntimeExtensionEntry(id);
  if (!entry) return undefined;
  return {
    id: entry.id,
    version: entry.version,
    manifest: entry.manifest,
    definition: entry.definition,
    styleUrls: [...entry.styleUrls]
  };
}

/** 是否已加载指定 runtime 扩展 */
export function isRuntimeExtensionLoaded(id: string): boolean {
  return getLoadedRuntimeExtensionEntry(id) !== undefined;
}

/** 已加载 runtime 扩展完整快照（按 id 升序，返回副本，仅含当前生效版本） */
export function listLoadedRuntimeExtensions(): LoadedRuntimeExtension[] {
  return listLoadedRuntimeExtensionEntries();
}

/** 已加载 runtime 扩展轻量快照（按 id 升序，仅含当前生效版本） */
export function listRuntimeExtensions(): Array<{
  id: string;
  version: string;
  manifest: RuntimeExtensionManifest;
}> {
  return listLoadedRuntimeExtensionEntries()
    .map(entry => ({
      id: entry.id,
      version: entry.version,
      manifest: entry.manifest
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** 清空全部已加载 runtime 扩展并使其在途 / 排队操作失效（管理 / 测试辅助） */
export function resetRuntimeExtensions(): void {
  cancelAllRuntimeExtensionOperations();
  for (const entry of listLoadedRuntimeExtensionEntries()) {
    unloadRuntimeExtension(entry.id);
  }
  clearLoadedRuntimeExtensions();
  resetEntryExecutionState();
}
