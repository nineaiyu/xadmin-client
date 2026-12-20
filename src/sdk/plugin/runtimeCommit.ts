import {
  defineExtension,
  getExtension,
  registerExtension,
  unregisterExtension
} from "./extension";
import type { ExtensionDefinition } from "./extension";
import {
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError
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
import { failureResult, messageOf } from "./runtimeResult";
import {
  injectRuntimeExtensionStyle,
  removeRuntimeExtensionStyles
} from "./runtimeStyles";

/**
 * runtime 扩展加载的提交阶段：校验入口导出的定义，并以「新版本完整成功才替换旧版本」
 * 的方式切换注册与样式。任一步失败都回滚到提交前状态并返回失败结果，不向顶层抛错。
 */

export function validateLoadedDefinition(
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

export function commitLoadedRuntimeExtension(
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
