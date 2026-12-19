import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExtension, resetExtensions } from "@/sdk/plugin/extension";
import { resetRuntimeExtensions } from "@/sdk/plugin/runtime";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "@/sdk/plugin/runtimeVersion";
import {
  getRuntimeExtensionsInitState,
  initRuntimeExtensions,
  resetRuntimeExtensionsHost,
  retryRuntimeExtensionsInit
} from "../runtimeExtensions";

const INDEX_URL = "/api/xadmin/extensions/index.json";

const VALID_MANIFEST = {
  schemaVersion: 1,
  id: "acme-retry",
  name: "Acme Retry",
  version: "1.0.0",
  host: `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`,
  sdk: "^1",
  entry: "entry.js",
  styles: ["style.css"]
};

function jsonResponse(payload: unknown, status = 200): Response {
  const body = JSON.stringify(payload);
  const response = {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => body
  };
  return response as Response;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.toString() : input.url;
}

function clearDomStyles(): void {
  for (const link of Array.from(
    document.querySelectorAll("link[data-xadmin-runtime-ext]")
  )) {
    link.remove();
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 20; index += 1) {
    await Promise.resolve();
  }
}

function successLoadModule() {
  let moduleLoads = 0;
  const loadModule = async () => {
    moduleLoads += 1;
    return { default: { id: "acme-retry", version: "1.0.0" } };
  };
  return { loadModule, getModuleLoads: () => moduleLoads };
}

describe("initRuntimeExtensions 重试边界、取消与重置", () => {
  beforeEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
  });

  afterEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("默认退避序列 [1000, 2000, 4000]：逐次等待，耗尽后 failed 且无残留计时器", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule, getModuleLoads } = successLoadModule();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      timeoutMs: 5000
    });
    await flushMicrotasks();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 1
    });
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 2
    });
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 3
    });

    await vi.advanceTimersByTimeAsync(4000);
    await expect(pending).resolves.toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(getModuleLoads()).toBe(0);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "failed",
      attempts: 4,
      error: expect.stringContaining("HTTP 500")
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("retryDelaysMs 过滤负数与非有限值，仅保留有效等待项", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule } = successLoadModule();

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [-500, Number.NaN, Number.POSITIVE_INFINITY, 0]
    });

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "failed",
      attempts: 2,
      error: expect.stringContaining("HTTP 500")
    });
  });

  it("超大重试间隔被钳制到定时器安全上限，不会退化为 1ms 热重试", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule } = successLoadModule();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1e12],
      timeoutMs: 5000
    });
    await flushMicrotasks();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const delays = setTimeoutSpy.mock.calls.map(call => call[1]);
    expect(delays).toContain(2_147_483_647);
    expect(delays).not.toContain(1e12);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 1
    });

    resetRuntimeExtensionsHost();
    expect(vi.getTimerCount()).toBe(0);
    await expect(pending).resolves.toBeUndefined();
  });

  it("外部 signal 已中止时不发起索引请求并回到 idle", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ extensions: [] })
    );
    const controller = new AbortController();
    controller.abort();
    const { loadModule } = successLoadModule();

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl,
        loadModule,
        signal: controller.signal,
        retryDelaysMs: [0, 0]
      })
    ).resolves.toBeUndefined();

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
  });

  it("外部 signal 在索引请求进行中中止：中止请求、不重试并回到 idle", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const controller = new AbortController();
    let capturedSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn<typeof fetch>((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    });
    const { loadModule } = successLoadModule();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      signal: controller.signal,
      retryDelaysMs: [1000],
      timeoutMs: 5000
    });
    await flushMicrotasks();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(capturedSignal?.aborted).toBe(false);
    controller.abort();
    await expect(pending).resolves.toBeUndefined();

    expect(capturedSignal?.aborted).toBe(true);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("重置中止在途索引请求且旧任务不回写，下一次初始化重新拉取", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    let firstSignal: AbortSignal | undefined;
    let indexCalls = 0;
    const fetchImpl: typeof fetch = (input, init) => {
      if (urlOf(input) !== INDEX_URL) {
        return Promise.resolve(jsonResponse({ detail: "missing" }, 404));
      }
      indexCalls += 1;
      if (indexCalls === 1) {
        firstSignal = init?.signal ?? undefined;
        return new Promise<Response>(() => undefined);
      }
      return Promise.resolve(jsonResponse({ extensions: [VALID_MANIFEST] }));
    };
    const { loadModule, getModuleLoads } = successLoadModule();
    const first = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000]
    });
    await flushMicrotasks();

    expect(indexCalls).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 1
    });
    resetRuntimeExtensionsHost();
    expect(firstSignal?.aborted).toBe(true);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
    await expect(first).resolves.toBeUndefined();
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });

    const second = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000]
    });
    expect(second).not.toBe(first);
    await expect(second).resolves.toBeUndefined();
    expect(indexCalls).toBe(2);
    expect(getModuleLoads()).toBe(1);
    expect(getExtension("acme-retry")?.version).toBe("1.0.0");
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("重置中止在途扩展入口加载，旧任务不注册扩展", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const manifest = { ...VALID_MANIFEST, id: "acme-inflight" };
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      return jsonResponse({ extensions: [manifest] });
    };
    let entryCalls = 0;
    const loadModule = async () => {
      entryCalls += 1;
      return new Promise<{ default?: unknown }>(() => undefined);
    };
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule
    });
    await flushMicrotasks();

    expect(entryCalls).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 1
    });
    resetRuntimeExtensionsHost();
    await expect(pending).resolves.toBeUndefined();

    expect(getExtension("acme-inflight")).toBeUndefined();
    expect(
      document.querySelectorAll('link[data-xadmin-runtime-ext="acme-inflight"]')
    ).toHaveLength(0);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("重试等待期间重复调用 init 与 retry 复用同一 Promise", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule } = successLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000],
      timeoutMs: 5000
    };
    const first = initRuntimeExtensions(options);
    await flushMicrotasks();
    const again = initRuntimeExtensions(options);
    const manual = retryRuntimeExtensionsInit(options);
    expect(again).toBe(first);
    expect(manual).toBe(first);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    resetRuntimeExtensionsHost();
    await expect(first).resolves.toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("连续多次失败后恢复成功：每次初始化独立计数并清除旧错误", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return indexCalls <= 2
        ? jsonResponse({ detail: "boom" }, 500)
        : jsonResponse({ extensions: [VALID_MANIFEST] });
    };
    const { loadModule, getModuleLoads } = successLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    };

    await initRuntimeExtensions(options);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "failed",
      attempts: 1,
      error: expect.stringContaining("HTTP 500")
    });

    await retryRuntimeExtensionsInit(options);
    expect(indexCalls).toBe(2);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "failed",
      attempts: 1,
      error: expect.stringContaining("HTTP 500")
    });

    await retryRuntimeExtensionsInit(options);
    expect(indexCalls).toBe(3);
    expect(getModuleLoads()).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });
  });
});
