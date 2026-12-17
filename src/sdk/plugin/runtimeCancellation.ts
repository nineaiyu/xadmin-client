import { createLinkedAbortScope } from "./runtimeAbort";

/**
 * runtime 扩展操作代次与取消作用域。
 *
 * 每个 id 维护独立代次，全局代次在 reset 时递增；作用域创建时捕获代次与外部
 * AbortSignal，取消时立即 abort 关联请求并 resolve cancelled promise。同 id 的
 * 加载 / 重载任务通过串行队列保证正常顺序，取消时不再等待前序未结束的 Promise。
 */
let globalEpoch = 0;
const epochById = new Map<string, number>();

export interface RuntimeExtensionCancelScope {
  readonly signal?: AbortSignal;
  isCancelled: () => boolean;
  readonly cancelled: Promise<void>;
  dispose: () => void;
}

export interface RuntimeExtensionTaskContext extends RuntimeExtensionCancelScope {
  id: string;
}

interface CancelScopeRecord {
  trigger: () => void;
}

const scopesById = new Map<string, Set<CancelScopeRecord>>();
const globalScopes = new Set<CancelScopeRecord>();

/** 创建取消作用域：捕获 id / 全局代次并监听外部信号；id 为空仅受全局代次影响 */
export function createRuntimeExtensionCancelScope(
  id?: string,
  externalSignal?: AbortSignal
): RuntimeExtensionCancelScope {
  const idEpoch = id === undefined ? 0 : (epochById.get(id) ?? 0);
  const capturedGlobal = globalEpoch;
  const abortScope = createLinkedAbortScope([externalSignal]);
  let notified = false;
  let resolveCancelled!: () => void;
  const cancelled = new Promise<void>(resolve => {
    resolveCancelled = resolve;
  });
  const isCancelled = () =>
    externalSignal?.aborted === true ||
    capturedGlobal !== globalEpoch ||
    (id !== undefined && (epochById.get(id) ?? 0) !== idEpoch);
  const trigger = () => {
    if (notified || !isCancelled()) return;
    notified = true;
    abortScope.abort();
    resolveCancelled();
  };
  const record: CancelScopeRecord = { trigger };
  if (id === undefined) {
    globalScopes.add(record);
  } else {
    let set = scopesById.get(id);
    if (!set) {
      set = new Set();
      scopesById.set(id, set);
    }
    set.add(record);
  }
  const onExternalAbort = () => trigger();
  if (externalSignal) {
    if (externalSignal.aborted) trigger();
    else
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    externalSignal?.removeEventListener("abort", onExternalAbort);
    abortScope.dispose();
    if (id === undefined) {
      globalScopes.delete(record);
      return;
    }
    const set = scopesById.get(id);
    if (!set) return;
    set.delete(record);
    if (set.size === 0) scopesById.delete(id);
  };
  return { signal: abortScope.signal, isCancelled, cancelled, dispose };
}

function createTaskContext(
  id: string,
  signal?: AbortSignal
): RuntimeExtensionTaskContext {
  return { id, ...createRuntimeExtensionCancelScope(id, signal) };
}

function triggerScopes(records: Set<CancelScopeRecord> | undefined): void {
  if (!records) return;
  for (const record of Array.from(records)) record.trigger();
}

/** 使指定 id 此前入队 / 在途的加载与重载失效（卸载时调用） */
export function cancelRuntimeExtensionOperations(id: string): void {
  epochById.set(id, (epochById.get(id) ?? 0) + 1);
  triggerScopes(scopesById.get(id));
}

/** 使全部 id 此前入队 / 在途的加载与重载失效（重置时调用） */
export function cancelAllRuntimeExtensionOperations(): void {
  globalEpoch += 1;
  for (const set of Array.from(scopesById.values())) triggerScopes(set);
  triggerScopes(globalScopes);
}

interface PendingTaskEntry {
  tail: Promise<void>;
  isCancelled: () => boolean;
}

/** 同 id 的加载 / 重载任务串行队列：避免并发切换互相覆盖产生脏状态 */
const pendingTasks = new Map<string, PendingTaskEntry>();

export function enqueueRuntimeExtensionTask<T>(
  id: string,
  task: (context: RuntimeExtensionTaskContext) => Promise<T>,
  signal?: AbortSignal
): Promise<T> {
  const context = createTaskContext(id, signal);
  const previous = pendingTasks.get(id);
  const waitForTurn = async () => {
    if (!previous || previous.isCancelled()) return;
    await Promise.race([previous.tail, context.cancelled]);
  };
  const run = (async () => {
    await waitForTurn();
    try {
      return await task(context);
    } finally {
      context.dispose();
    }
  })();
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  const entry: PendingTaskEntry = { tail, isCancelled: context.isCancelled };
  pendingTasks.set(id, entry);
  void tail.finally(() => {
    if (pendingTasks.get(id) === entry) pendingTasks.delete(id);
  });
  return run;
}
