import {
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError
} from "./runtimeManifest";

/**
 * 单阶段超时竞速：任务或超时先到者胜出，超时抛 `XADM-EXT-008`。
 * 独立成模块，避免词条加载等只依赖超时能力的模块反向拉入 runtimeLoader 形成模块环。
 */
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
