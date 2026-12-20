import {
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError
} from "./runtimeManifest";
import type {
  RuntimeExtensionErrorCode,
  RuntimeExtensionLoadResult
} from "./runtimeManifest";

/**
 * runtime 扩展加载的结果构造与错误归一（加载器 / 热重载 / 提交阶段共用）。
 *
 * 失败结果统一为 `{ ok: false, id, version, code, error }`：加载链路任何阶段失败都
 * 返回结果对象而不向顶层抛错，调用方按 `code`（`XADM-EXT-*`）分诊。
 */

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function toRuntimeError(
  error: unknown,
  fallbackCode: RuntimeExtensionErrorCode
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
