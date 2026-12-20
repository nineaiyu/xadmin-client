import {
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError
} from "./runtimeManifest";
import { messageOf } from "./runtimeResult";

/**
 * runtime 扩展入口执行辅助：把校验通过的入口响应字节构造成 Blob URL 供动态导入，
 * 使「执行的字节」就是「校验过的字节」，不再依赖同一 URL 在缓存下取到同一份字节。
 * 入口非自包含（相对导入）/ 环境不支持 createObjectURL / CSP 禁止 blob: 时回退入口 URL。
 */

/** 已校验入口模块缓存：按带内容哈希的入口 URL 键控（对齐浏览器模块映射：同 URL 不重复求值） */
const verifiedEntryModuleCache = new Map<string, { default?: unknown }>();
/** 回退告警去重：同一原因只告警一次，避免重载 / 多扩展刷屏 */
const blobFallbackWarned = new Set<string>();
const RELATIVE_IMPORT_PATTERN =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](?:\.{1,2}\/|\/)/;

export function warnBlobFallbackOnce(key: string, message: string): void {
  if (blobFallbackWarned.has(key)) return;
  blobFallbackWarned.add(key);
  console.warn(`[runtime-extensions] ${message}`);
}

/** 清空已校验入口模块缓存与回退告警去重状态（resetRuntimeExtensions 调用） */
export function resetEntryExecutionState(): void {
  verifiedEntryModuleCache.clear();
  blobFallbackWarned.clear();
}

export function cachedVerifiedEntryModule(
  entryUrl: string
): { default?: unknown } | undefined {
  return verifiedEntryModuleCache.get(entryUrl);
}

export function cacheVerifiedEntryModule(
  entryUrl: string,
  loaded: { default?: unknown }
): void {
  verifiedEntryModuleCache.set(entryUrl, loaded);
}

/** 入口源码是否含相对 / 根路径模块说明符（非自包含单文件，blob URL 无法按其解析） */
export function hasRelativeEntryImport(bytes: Uint8Array): boolean {
  if (typeof TextDecoder !== "function") return false;
  try {
    return RELATIVE_IMPORT_PATTERN.test(new TextDecoder().decode(bytes));
  } catch {
    return false;
  }
}

/**
 * 用校验通过的入口响应字节构造 Blob URL（`text/javascript`）。
 * 相对导入 / 环境不支持 / 创建失败时告警一次并返回 null（调用方回退入口 URL 导入）。
 */
export function createVerifiedEntryBlobUrl(bytes: Uint8Array): string | null {
  if (hasRelativeEntryImport(bytes)) {
    warnBlobFallbackOnce(
      "relative-import",
      "入口含相对导入（非自包含单文件），无法经 blob URL 解析相对模块，已回退为入口 URL 动态导入"
    );
    return null;
  }
  if (
    typeof Blob !== "function" ||
    typeof URL !== "function" ||
    typeof URL.createObjectURL !== "function"
  ) {
    warnBlobFallbackOnce(
      "unsupported",
      "当前环境不支持 blob URL（缺少 URL.createObjectURL / Blob），已回退为入口 URL 动态导入"
    );
    return null;
  }
  try {
    const blob = new Blob([new Uint8Array(bytes)], { type: "text/javascript" });
    return URL.createObjectURL(blob);
  } catch (error) {
    warnBlobFallbackOnce(
      "create-failed",
      `创建入口 blob URL 失败（${messageOf(error)}），已回退为入口 URL 动态导入`
    );
    return null;
  }
}

export function revokeVerifiedEntryBlobUrl(url: string): void {
  if (typeof URL !== "function" || typeof URL.revokeObjectURL !== "function") {
    return;
  }
  try {
    URL.revokeObjectURL(url);
  } catch (error) {
    console.warn(
      `[runtime-extensions] 释放入口 blob URL 失败：${messageOf(error)}`
    );
  }
}

/** 超时 / 取消属终止语义不回退；其它导入失败（CSP 禁止 blob: 等）回退入口 URL */
export function blocksBlobFallback(error: unknown): boolean {
  return (
    error instanceof RuntimeExtensionError &&
    (error.code === RUNTIME_EXTENSION_ERROR_CODES.timeout ||
      error.code === RUNTIME_EXTENSION_ERROR_CODES.cancelled)
  );
}
