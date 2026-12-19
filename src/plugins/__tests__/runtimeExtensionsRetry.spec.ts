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

describe("initRuntimeExtensions 失败重试与诊断状态", () => {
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

  it("索引首次失败后自动重试成功，只加载一次扩展并进入 ready", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return indexCalls === 1
        ? jsonResponse({ detail: "boom" }, 500)
        : jsonResponse({ extensions: [VALID_MANIFEST] });
    };
    const { loadModule, getModuleLoads } = successLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [0]
    };

    await initRuntimeExtensions(options);

    expect(indexCalls).toBe(2);
    expect(getModuleLoads()).toBe(1);
    expect(getExtension("acme-retry")?.version).toBe("1.0.0");
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 2
    });
    expect(warnSpy).toHaveBeenCalled();

    await initRuntimeExtensions(options);
    expect(indexCalls).toBe(2);
    expect(getModuleLoads()).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 2
    });
  });

  it("重试耗尽后进入 failed 并保留错误，再次调用可重新发起并成功", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let failing = true;
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return failing
        ? jsonResponse({ detail: "boom" }, 500)
        : jsonResponse({ extensions: [VALID_MANIFEST] });
    };
    const { loadModule, getModuleLoads } = successLoadModule();

    const first = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [0, 0]
    });
    await expect(first).resolves.toBeUndefined();
    expect(indexCalls).toBe(3);
    const failedState = getRuntimeExtensionsInitState();
    expect(failedState.status).toBe("failed");
    expect(failedState.attempts).toBe(3);
    expect(failedState.error).toContain("HTTP 500");
    expect(getExtension("acme-retry")).toBeUndefined();
    expect(getModuleLoads()).toBe(0);

    failing = false;
    const second = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    });
    expect(second).not.toBe(first);
    await expect(second).resolves.toBeUndefined();
    expect(indexCalls).toBe(4);
    expect(getModuleLoads()).toBe(1);
    expect(getExtension("acme-retry")?.version).toBe("1.0.0");
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });
  });

  it("retryRuntimeExtensionsInit 在失败后重新发起，就绪后不重复拉取", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let failing = true;
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return failing
        ? jsonResponse({ detail: "boom" }, 500)
        : jsonResponse({ extensions: [VALID_MANIFEST] });
    };
    const { loadModule, getModuleLoads } = successLoadModule();
    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    });
    expect(getRuntimeExtensionsInitState().status).toBe("failed");
    expect(indexCalls).toBe(1);

    failing = false;
    await retryRuntimeExtensionsInit({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    });
    expect(indexCalls).toBe(2);
    expect(getModuleLoads()).toBe(1);
    expect(getExtension("acme-retry")?.version).toBe("1.0.0");
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });

    await retryRuntimeExtensionsInit({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    });
    expect(indexCalls).toBe(2);
  });

  it("进行中重复调用复用同一 Promise 且只拉取一次索引", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    let resolveIndex!: (response: Response) => void;
    let indexCalls = 0;
    const fetchImpl: typeof fetch = input => {
      if (urlOf(input) !== INDEX_URL) {
        return Promise.resolve(jsonResponse({ detail: "missing" }, 404));
      }
      indexCalls += 1;
      return new Promise<Response>(resolve => {
        resolveIndex = resolve;
      });
    };
    const { loadModule, getModuleLoads } = successLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [0]
    };

    const first = initRuntimeExtensions(options);
    const second = initRuntimeExtensions(options);
    expect(second).toBe(first);
    expect(indexCalls).toBe(1);
    expect(getRuntimeExtensionsInitState().status).toBe("loading");

    resolveIndex(jsonResponse({ extensions: [VALID_MANIFEST] }));
    await Promise.all([first, second]);

    expect(indexCalls).toBe(1);
    expect(getModuleLoads()).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });
  });

  it("retryDelaysMs 传空数组时关闭自动重试", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return jsonResponse({ detail: "boom" }, 500);
    };
    const { loadModule, getModuleLoads } = successLoadModule();

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: []
    });

    expect(indexCalls).toBe(1);
    expect(getModuleLoads()).toBe(0);
    expect(getExtension("acme-retry")).toBeUndefined();
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "failed",
      attempts: 1,
      error: expect.stringContaining("HTTP 500")
    });
  });

  it("单扩展加载失败只告警跳过，不触发索引重试", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failingManifest = { ...VALID_MANIFEST, id: "fail-retry" };
    let indexCalls = 0;
    const fetchImpl: typeof fetch = async input => {
      if (urlOf(input) !== INDEX_URL) {
        return jsonResponse({ detail: "missing" }, 404);
      }
      indexCalls += 1;
      return jsonResponse({
        extensions: [failingManifest, VALID_MANIFEST]
      });
    };
    const loadModule = async (url: string) => {
      if (url.includes("/fail-retry/")) throw new Error("boom");
      return { default: { id: "acme-retry", version: "1.0.0" } };
    };

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [0, 0]
    });

    expect(indexCalls).toBe(1);
    expect(getExtension("acme-retry")?.id).toBe("acme-retry");
    expect(getExtension("fail-retry")).toBeUndefined();
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 1
    });
  });

  it("重置时清理未决重试计时器，不再继续重试", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule } = successLoadModule();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000],
      timeoutMs: 5000
    });
    await flushMicrotasks();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "loading",
      attempts: 1
    });
    expect(vi.getTimerCount()).toBe(1);

    resetRuntimeExtensionsHost();
    expect(vi.getTimerCount()).toBe(0);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
    await expect(pending).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("外部 signal 取消时中止重试等待并回到 idle", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const controller = new AbortController();
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ detail: "boom" }, 500)
    );
    const { loadModule } = successLoadModule();
    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000],
      timeoutMs: 5000,
      signal: controller.signal
    });
    await flushMicrotasks();

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await expect(pending).resolves.toBeUndefined();

    expect(vi.getTimerCount()).toBe(0);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "idle",
      attempts: 0
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("索引请求超时后进入重试并在下一次成功", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let indexCalls = 0;
    const fetchImpl: typeof fetch = input => {
      if (urlOf(input) !== INDEX_URL) {
        return Promise.resolve(jsonResponse({ detail: "missing" }, 404));
      }
      indexCalls += 1;
      if (indexCalls === 1) return new Promise<Response>(() => undefined);
      return Promise.resolve(jsonResponse({ extensions: [VALID_MANIFEST] }));
    };
    const { loadModule, getModuleLoads } = successLoadModule();

    const pending = initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule,
      retryDelaysMs: [1000],
      timeoutMs: 100
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(indexCalls).toBe(1);
    expect(getRuntimeExtensionsInitState().status).toBe("loading");

    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toBeUndefined();
    expect(indexCalls).toBe(2);
    expect(getModuleLoads()).toBe(1);
    expect(getRuntimeExtensionsInitState()).toEqual({
      status: "ready",
      attempts: 2
    });
  });
});
