import {
  createLinkedAbortScope,
  raceWithCancellation
} from "@/sdk/plugin/runtimeAbort";
import {
  listLoadedRuntimeExtensions,
  unloadRuntimeExtension
} from "@/sdk/plugin/runtime";
import {
  createRuntimeExtensionCancelScope,
  messageOf,
  peekManifestString,
  resolveTimeoutMs,
  withTimeout
} from "@/sdk/plugin/runtimeLoader";
import type { RuntimeExtensionCancelScope } from "@/sdk/plugin/runtimeLoader";
import {
  DEFAULT_RUNTIME_EXTENSION_BASE_URL,
  RUNTIME_EXTENSION_ERROR_CODES,
  RuntimeExtensionError,
  normalizeRuntimeExtensionBaseUrl
} from "@/sdk/plugin/runtimeManifest";
import type { RuntimeExtensionLoadOptions } from "@/sdk/plugin/runtimeManifest";
import { loadIndexedRuntimeExtension } from "./runtimeExtensionLoader";
import type { RuntimeExtensionLoadState } from "./runtimeExtensionLoader";

export type { RuntimeExtensionLoadState } from "./runtimeExtensionLoader";

/**
 * runtime 扩展宿主接入。
 *
 * 默认开启：仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false" 时关闭；
 * 开启时拉取 `${baseUrl}/index.json`（形状 `{"extensions":[...]}`）并逐个加载；
 * 任一条失败只告警，不阻塞启动、不向顶层抛错。扩展加载采用「先预取并校验词条、
 * 再加载入口、最后原子替换词条」的顺序：词条预取失败时不加载扩展；提交后词条替换
 * 失败时回滚该扩展加载并告警，不留下缺词条或坏词条的半成品。
 * 重复调用只初始化一次（复用同一 Promise）；索引变化后用 `rescanRuntimeExtensions`
 * 重新扫描。
 *
 * 索引级失败（网络 / HTTP / 超时 / 非法格式）按 `retryDelaysMs` 做有界自动重试；
 * 重试耗尽后进入 failed 状态并清空在途缓存，再次调用可重新发起初始化。
 * 单扩展加载失败仍只告警跳过，不触发整批重试，结果见
 * `getRuntimeExtensionLoadStates()`。
 */
export type RuntimeExtensionsInitStatus =
  "idle" | "loading" | "ready" | "failed";

export interface RuntimeExtensionsInitState {
  status: RuntimeExtensionsInitStatus;
  /** 当前 / 最近一次初始化已发起的索引尝试次数 */
  attempts: number;
  /** 最近一次索引级失败的诊断信息 */
  error?: string;
}

/** 初始化可注入选项：在加载选项上增加索引失败后的重试等待序列 */
export interface RuntimeExtensionsInitOptions extends RuntimeExtensionLoadOptions {
  /**
   * 索引失败后的重试等待序列（毫秒），默认 `[1000, 2000, 4000]`（最多重试 3 次）；
   * 传 `[]` 关闭自动重试。仅索引级失败参与重试。
   */
  retryDelaysMs?: number[];
}

const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000];
/** setTimeout 可接受的最大延时（超出后 Node 会按 1ms 处理造成热循环） */
const MAX_RETRY_DELAY_MS = 2_147_483_647;

let initPromise: Promise<void> | null = null;
let initState: RuntimeExtensionsInitState = { status: "idle", attempts: 0 };
/** 最近一轮初始化中每个索引条目的加载结果（按索引顺序；重新初始化时重建） */
let loadStates: RuntimeExtensionLoadState[] = [];
/** 等待初始化结束的订阅者（只等待，不发起初始化） */
let settleWaiters: Array<() => void> = [];
let hostGeneration = 0;
let cancelActiveRetryWait: (() => void) | null = null;
let cancelActiveInit: (() => void) | null = null;

/**
 * runtime 扩展开关（宿主唯一判定入口）：
 * 默认开启，仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false"（忽略大小写与首尾空白）时关闭。
 */
export function isRuntimeExtensionsEnabled(
  env: Record<string, unknown> = import.meta.env
): boolean {
  const value = env.VITE_RUNTIME_EXTENSIONS;
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return true;
  const normalized = value.trim().toLowerCase();
  return normalized !== "0" && normalized !== "false";
}

function createExtensionList(payload: unknown): unknown[] | null {
  if (
    typeof payload !== "object" ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return null;
  }
  const extensions: unknown = Reflect.get(payload, "extensions");
  return Array.isArray(extensions) ? extensions : null;
}

function cancelledHostError(label: string): RuntimeExtensionError {
  return new RuntimeExtensionError(
    RUNTIME_EXTENSION_ERROR_CODES.cancelled,
    `${label}已取消`
  );
}

interface StartupIndexResult {
  ok: boolean;
  status: number;
  payload?: unknown;
}

/** 拉取扩展索引（绑定取消作用域与单阶段超时，中止/取消时立即结束） */
async function requestStartupIndex(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
  scope: RuntimeExtensionCancelScope
): Promise<StartupIndexResult> {
  const abort = createLinkedAbortScope([scope.signal]);
  try {
    const request = fetchImpl(
      url,
      abort.signal ? { signal: abort.signal } : undefined
    );
    const response = await withTimeout(
      raceWithCancellation(request, scope.cancelled, () =>
        cancelledHostError(`拉取扩展索引 ${url}`)
      ),
      timeoutMs,
      `拉取扩展索引 ${url}`
    );
    if (!response.ok) return { ok: false, status: response.status };
    const payload: unknown = await withTimeout(
      raceWithCancellation(
        Promise.resolve(response.json()),
        scope.cancelled,
        () => cancelledHostError(`解析扩展索引 ${url}`)
      ),
      timeoutMs,
      `解析扩展索引 ${url}`
    );
    return { ok: true, status: response.status, payload };
  } catch (error) {
    abort.abort();
    throw error;
  } finally {
    abort.dispose();
  }
}

function resolveRetryDelays(value: number[] | undefined): number[] {
  if (!Array.isArray(value)) return [...DEFAULT_RETRY_DELAYS_MS];
  return value
    .filter(delay => Number.isFinite(delay) && delay >= 0)
    .map(delay => Math.min(delay, MAX_RETRY_DELAY_MS));
}

type IndexAttemptOutcome =
  | { kind: "success"; list: unknown[] }
  | { kind: "failure"; message: string; detail?: unknown }
  | { kind: "cancelled" };

async function requestExtensionList(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
  scope: RuntimeExtensionCancelScope
): Promise<IndexAttemptOutcome> {
  let index: StartupIndexResult;
  try {
    index = await requestStartupIndex(fetchImpl, url, timeoutMs, scope);
  } catch (error) {
    if (scope.isCancelled()) return { kind: "cancelled" };
    return {
      kind: "failure",
      message: `初始化扩展失败：${messageOf(error)}`,
      detail: error
    };
  }
  if (!index.ok) {
    return {
      kind: "failure",
      message: `拉取扩展索引失败：HTTP ${index.status}`
    };
  }
  const list = createExtensionList(index.payload);
  if (!list) {
    return {
      kind: "failure",
      message: "扩展索引格式非法：缺少 extensions 数组"
    };
  }
  return { kind: "success", list };
}

/** 等待重试间隔：取消 / 重置时立即结束并清理计时器（返回 false 表示被取消） */
function waitBeforeRetry(
  delayMs: number,
  scope: RuntimeExtensionCancelScope
): Promise<boolean> {
  if (scope.isCancelled()) return Promise.resolve(false);
  if (!(delayMs > 0)) return Promise.resolve(true);
  return new Promise<boolean>(resolve => {
    let settled = false;
    function finish(completed: boolean): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (cancelActiveRetryWait === cancelWait) cancelActiveRetryWait = null;
      resolve(completed);
    }
    const timer = setTimeout(() => finish(true), delayMs);
    const cancelWait = () => finish(false);
    cancelActiveRetryWait = cancelWait;
    void scope.cancelled.then(() => finish(false));
  });
}

type StartupListOutcome =
  | { kind: "success"; list: unknown[]; attempts: number }
  | { kind: "failure"; message: string; attempts: number }
  | { kind: "cancelled" };

async function resolveStartupExtensionList(
  fetchImpl: typeof fetch,
  url: string,
  timeoutMs: number,
  retryDelays: number[],
  scope: RuntimeExtensionCancelScope,
  isStale: () => boolean
): Promise<StartupListOutcome> {
  const maxAttempts = 1 + retryDelays.length;
  let attempts = 0;
  let lastMessage = "初始化扩展失败：未知错误";
  while (attempts < maxAttempts) {
    if (isStale()) return { kind: "cancelled" };
    attempts += 1;
    initState = { status: "loading", attempts };
    const outcome = await requestExtensionList(
      fetchImpl,
      url,
      timeoutMs,
      scope
    );
    if (outcome.kind === "cancelled" || isStale()) {
      return { kind: "cancelled" };
    }
    if (outcome.kind === "success") {
      return { kind: "success", list: outcome.list, attempts };
    }
    lastMessage = outcome.message;
    if (outcome.detail !== undefined) {
      console.warn(`[runtime-extensions] ${outcome.message}`, outcome.detail);
    } else {
      console.warn(`[runtime-extensions] ${outcome.message}`);
    }
    if (attempts >= maxAttempts) break;
    const waited = await waitBeforeRetry(retryDelays[attempts - 1], scope);
    if (!waited || isStale()) return { kind: "cancelled" };
  }
  return { kind: "failure", message: lastMessage, attempts };
}

/** 重新扫描后卸载索引中已不存在的已加载扩展（安装 / 移除后的状态校正） */
function unloadExtensionsMissingFromIndex(list: unknown[]): void {
  const indexedIds = new Set(
    list.map(item => peekManifestString(item, "id")).filter(id => id !== "")
  );
  for (const entry of listLoadedRuntimeExtensions()) {
    if (indexedIds.has(entry.id)) continue;
    console.warn(
      `[runtime-extensions] 扩展 ${entry.id} 已不在索引中，已从当前页面卸载`
    );
    unloadRuntimeExtension(entry.id);
  }
}

async function runInitRuntimeExtensions(
  options: RuntimeExtensionsInitOptions,
  prune: boolean
): Promise<void> {
  const initAbort = createLinkedAbortScope([options.signal]);
  const scope = createRuntimeExtensionCancelScope(undefined, initAbort.signal);
  const generation = hostGeneration;
  const isStale = () => generation !== hostGeneration || scope.isCancelled();
  const abortInit = () => initAbort.abort();
  cancelActiveInit = abortInit;
  try {
    initState = { status: "loading", attempts: 0 };
    loadStates = [];
    const baseUrl = normalizeRuntimeExtensionBaseUrl(
      options.baseUrl ?? DEFAULT_RUNTIME_EXTENSION_BASE_URL
    );
    const fetchImpl = options.fetchImpl ?? globalThis.fetch;
    if (typeof fetchImpl !== "function") {
      const message = "当前环境缺少 fetch，跳过扩展加载";
      console.warn(`[runtime-extensions] ${message}`);
      if (!isStale()) {
        initState = { status: "failed", attempts: 0, error: message };
      }
      return;
    }
    const outcome = await resolveStartupExtensionList(
      fetchImpl,
      `${baseUrl}/index.json`,
      resolveTimeoutMs(options.timeoutMs),
      resolveRetryDelays(options.retryDelaysMs),
      scope,
      isStale
    );
    if (outcome.kind !== "success") {
      if (outcome.kind === "failure" && !isStale()) {
        initState = {
          status: "failed",
          attempts: outcome.attempts,
          error: outcome.message
        };
      }
      return;
    }
    if (prune && !isStale()) unloadExtensionsMissingFromIndex(outcome.list);
    const itemOptions = scope.signal
      ? { ...options, signal: scope.signal }
      : options;
    const recordLoadState = (state: RuntimeExtensionLoadState): void => {
      if (!isStale()) loadStates.push(state);
    };
    for (const item of outcome.list) {
      if (isStale()) return;
      await loadIndexedRuntimeExtension(
        item,
        itemOptions,
        baseUrl,
        recordLoadState
      );
    }
    if (!isStale()) {
      initState = { status: "ready", attempts: outcome.attempts };
    }
  } catch (error) {
    if (isStale()) return;
    console.warn("[runtime-extensions] 初始化扩展失败：", error);
    initState = {
      status: "failed",
      attempts: initState.attempts,
      error: messageOf(error)
    };
  } finally {
    if (cancelActiveInit === abortInit) cancelActiveInit = null;
    if (
      generation === hostGeneration &&
      scope.isCancelled() &&
      initState.status === "loading"
    ) {
      initState = { status: "idle", attempts: 0 };
    }
    scope.dispose();
    initAbort.dispose();
  }
}

/** 读取 runtime 扩展初始化诊断状态（返回快照副本） */
export function getRuntimeExtensionsInitState(): RuntimeExtensionsInitState {
  return { ...initState };
}

/** 最近一轮初始化中每个扩展的加载结果（按索引顺序，返回快照副本） */
export function getRuntimeExtensionLoadStates(): RuntimeExtensionLoadState[] {
  return loadStates.map(state => ({ ...state }));
}

function isSettledState(state: RuntimeExtensionsInitState): boolean {
  return state.status === "ready" || state.status === "failed";
}

/** 通知等待者：仅在初始化确实结束（就绪 / 失败）时；被重置回 idle 时不通知 */
function notifySettled(): void {
  if (!isSettledState(initState)) return;
  const waiters = settleWaiters;
  settleWaiters = [];
  for (const waiter of waiters) waiter();
}

/** runtime 扩展初始化是否已结束、无需等待：功能关闭、已就绪或已失败 */
export function isRuntimeExtensionsSettled(): boolean {
  return !isRuntimeExtensionsEnabled() || isSettledState(initState);
}

/**
 * 等待当前（或即将开始）的初始化结束并返回状态快照；只等待，不主动发起初始化。
 * 供路由层把「页面组件未匹配」的判定推迟到 runtime 扩展加载完成之后，
 * 避免把「扩展尚未加载」误报成「缺页面文件」。
 */
export function whenRuntimeExtensionsSettled(): Promise<RuntimeExtensionsInitState> {
  if (isRuntimeExtensionsSettled()) return Promise.resolve({ ...initState });
  return new Promise(resolve => {
    settleWaiters.push(() => resolve(getRuntimeExtensionsInitState()));
  });
}

/** 发起一轮初始化（进行中复用同一 Promise）；`prune` 为真时先卸载索引中已不存在的已加载扩展 */
function startRuntimeExtensionsInit(
  options: RuntimeExtensionsInitOptions,
  prune: boolean
): Promise<void> {
  if (!isRuntimeExtensionsEnabled()) {
    return Promise.resolve();
  }
  if (initPromise) return initPromise;
  const generation = hostGeneration;
  const promise = runInitRuntimeExtensions(options, prune)
    .catch(error => {
      if (generation !== hostGeneration) return;
      console.warn("[runtime-extensions] 初始化扩展失败：", error);
      initState = {
        status: "failed",
        attempts: initState.attempts,
        error: messageOf(error)
      };
    })
    .then(() => {
      if (initState.status !== "ready" && generation === hostGeneration) {
        initPromise = null;
      }
      if (generation === hostGeneration) notifySettled();
    });
  initPromise = promise;
  return promise;
}

/**
 * 初始化 runtime 扩展（默认开启，显式关闭时立即返回；开启时拉取索引并逐个加载，幂等）。
 * 进行中复用同一 Promise；成功后保持幂等（不会感知索引变化，需重新扫描时用
 * `rescanRuntimeExtensions`）；失败后清空缓存以便再次调用或手动重试。
 */
export function initRuntimeExtensions(
  options: RuntimeExtensionsInitOptions = {}
): Promise<void> {
  return startRuntimeExtensionsInit(options, false);
}

/**
 * 重新扫描扩展索引（管理面板安装 / 移除后的联动入口）：中止在途初始化并重新拉取
 * index.json、逐个加载；已加载的扩展按新索引重新校验加载（同 id 新版本完整成功才替换），
 * 索引中已不存在的已加载扩展被卸载。返回结束后的初始化状态快照。
 */
export async function rescanRuntimeExtensions(
  options: RuntimeExtensionsInitOptions = {}
): Promise<RuntimeExtensionsInitState> {
  if (!isRuntimeExtensionsEnabled()) return getRuntimeExtensionsInitState();
  resetRuntimeExtensionsHost();
  await startRuntimeExtensionsInit(options, true);
  return getRuntimeExtensionsInitState();
}

/**
 * 手动重试 runtime 扩展初始化：加载中复用当前 Promise，已就绪时不重复拉取，
 * 空闲或失败后重新发起索引加载。
 */
export function retryRuntimeExtensionsInit(
  options: RuntimeExtensionsInitOptions = {}
): Promise<void> {
  if (!isRuntimeExtensionsEnabled()) {
    return Promise.resolve();
  }
  if (initPromise) return initPromise;
  if (initState.status === "ready") return Promise.resolve();
  return initRuntimeExtensions(options);
}

/** 测试辅助：重置初始化幂等标记与诊断状态（中止在途初始化并清理重试计时器，不卸载已加载扩展） */
export function resetRuntimeExtensionsHost(): void {
  hostGeneration += 1;
  initPromise = null;
  cancelActiveRetryWait?.();
  cancelActiveRetryWait = null;
  cancelActiveInit?.();
  cancelActiveInit = null;
  initState = { status: "idle", attempts: 0 };
  loadStates = [];
}
