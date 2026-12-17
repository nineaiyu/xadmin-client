/**
 * runtime 扩展取消辅助：请求级 AbortController 与取消竞速。
 *
 * 无 AbortController 的环境降级为空实现（调用方退回按代次丢弃结果的既有行为），
 * 不依赖 DOMException / AbortSignal.any 等较新能力。
 */

export interface LinkedAbortScope {
  readonly signal?: AbortSignal;
  abort: () => void;
  dispose: () => void;
}

/** 创建可链接父级信号的请求级 AbortController；无 AbortController 环境返回空实现 */
export function createLinkedAbortScope(
  parents: ReadonlyArray<AbortSignal | undefined> = []
): LinkedAbortScope {
  if (typeof AbortController !== "function") {
    return {
      signal: undefined,
      abort: () => undefined,
      dispose: () => undefined
    };
  }
  const controller = new AbortController();
  const listeners: Array<{ signal: AbortSignal; listener: () => void }> = [];
  for (const parent of parents) {
    if (!parent) continue;
    if (parent.aborted) {
      controller.abort();
      break;
    }
    const listener = () => {
      if (!controller.signal.aborted) controller.abort();
    };
    parent.addEventListener("abort", listener, { once: true });
    listeners.push({ signal: parent, listener });
  }
  return {
    signal: controller.signal,
    abort: () => {
      if (!controller.signal.aborted) controller.abort();
    },
    dispose: () => {
      for (const { signal, listener } of listeners) {
        signal.removeEventListener("abort", listener);
      }
      listeners.length = 0;
    }
  };
}

/**
 * 任务与取消信号竞速：取消先到则以 createCancelError() 拒绝，
 * 同时吸收被放弃任务的后续 rejection，避免未处理 Promise rejection。
 */
export function raceWithCancellation<T>(
  task: Promise<T>,
  cancelled: Promise<void> | undefined,
  createCancelError: () => Error
): Promise<T> {
  if (!cancelled) return task;
  const taskOutcome = task.then(
    value => ({ kind: "value" as const, value }),
    error => ({ kind: "error" as const, error })
  );
  const cancelOutcome = cancelled.then(() => ({ kind: "cancelled" as const }));
  return Promise.race([taskOutcome, cancelOutcome]).then(outcome => {
    if (outcome.kind === "cancelled") throw createCancelError();
    if (outcome.kind === "error") throw outcome.error;
    return outcome.value;
  });
}

/** 把 AbortSignal 转成一次性取消 Promise（已中止立即 resolve） */
export function abortSignalPromise(
  signal?: AbortSignal
): Promise<void> | undefined {
  if (!signal) return undefined;
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>(resolve => {
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
}
