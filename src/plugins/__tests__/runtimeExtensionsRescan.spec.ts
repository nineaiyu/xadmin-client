import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExtension, resetExtensions } from "@/sdk/plugin/extension";
import {
  isRuntimeExtensionLoaded,
  listRuntimeExtensions,
  resetRuntimeExtensions
} from "@/sdk/plugin/runtime";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "@/sdk/plugin/runtimeVersion";
import {
  getRuntimeExtensionLoadStates,
  getRuntimeExtensionsInitState,
  initRuntimeExtensions,
  rescanRuntimeExtensions,
  resetRuntimeExtensionsHost,
  whenRuntimeExtensionsSettled
} from "../runtimeExtensions";

const INDEX_URL = "/api/xadmin/extensions/index.json";

function manifestOf(id: string) {
  return {
    schemaVersion: 1,
    id,
    name: id,
    version: "1.0.0",
    host: `^${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`,
    sdk: "^1",
    entry: "entry.js"
  };
}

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

/** 可在用例中途改写索引内容的 fetch 桩 */
function createIndexFetch() {
  let index: { extensions: unknown[] } = { extensions: [] };
  let failNext = false;
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async input => {
    const url = String(input);
    calls.push(url);
    if (failNext) {
      failNext = false;
      return jsonResponse({ detail: "boom" }, 500);
    }
    return jsonResponse(index);
  };
  return {
    fetchImpl,
    calls,
    setIndex: (extensions: unknown[]) => {
      index = { extensions };
    },
    failNextRequest: () => {
      failNext = true;
    }
  };
}

/** 按入口地址区分扩展：指定 id 的入口加载失败 */
function createLoadModule(failingIds: string[] = []) {
  const loads: string[] = [];
  /** 入口地址形如 `<base>/<id>/<version>/entry.js` */
  const loadModule = async (url: string) => {
    loads.push(url);
    const id = url.split("/").at(-3) ?? "";
    if (failingIds.includes(id)) throw new Error(`入口加载失败：${id}`);
    return { default: { id, version: "1.0.0" } };
  };
  return { loadModule, loads };
}

describe("runtime 扩展加载结果与重新扫描", () => {
  beforeEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
  });

  afterEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("getRuntimeExtensionLoadStates 暴露每个扩展的加载结果：成功 / 失败及原因，单条失败不拖垮其余", async () => {
    const fetchMock = createIndexFetch();
    fetchMock.setIndex([
      manifestOf("ok-ext"),
      manifestOf("bad-ext"),
      { ...manifestOf("Bad Id") },
      42
    ]);
    const { loadModule } = createLoadModule(["bad-ext"]);

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    const states = getRuntimeExtensionLoadStates();
    expect(states).toEqual([
      { id: "ok-ext", version: "1.0.0", status: "loaded" },
      {
        id: "bad-ext",
        version: "1.0.0",
        status: "failed",
        code: "XADM-EXT-005",
        error: expect.stringContaining("入口加载失败：bad-ext")
      },
      {
        // 清单非法的条目保留原始 id / version 片段，便于定位是哪个条目
        id: "Bad Id",
        version: "1.0.0",
        status: "failed",
        error: expect.stringContaining("扩展清单不合法")
      },
      {
        // 连 id 都读不出时给占位值
        id: "<unknown>",
        version: "",
        status: "failed",
        error: expect.stringContaining("扩展清单不合法")
      }
    ]);
    expect(isRuntimeExtensionLoaded("ok-ext")).toBe(true);
    expect(isRuntimeExtensionLoaded("bad-ext")).toBe(false);
    // 返回的是快照副本，外部改动不影响内部状态
    states[0]!.status = "failed";
    expect(getRuntimeExtensionLoadStates()[0]!.status).toBe("loaded");
  });

  it("索引级失败时没有逐条加载结果，状态保持 failed", async () => {
    const fetchMock = createIndexFetch();
    fetchMock.failNextRequest();
    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      retryDelaysMs: []
    });
    expect(getRuntimeExtensionsInitState().status).toBe("failed");
    expect(getRuntimeExtensionLoadStates()).toEqual([]);
  });

  it("rescanRuntimeExtensions 重新扫描索引：新装的扩展被加载，索引中已不存在的已加载扩展被卸载", async () => {
    const fetchMock = createIndexFetch();
    fetchMock.setIndex([manifestOf("first-ext")]);
    const { loadModule } = createLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    };
    await initRuntimeExtensions(options);
    expect(listRuntimeExtensions().map(item => item.id)).toEqual(["first-ext"]);
    expect(getRuntimeExtensionsInitState().status).toBe("ready");

    // 首次初始化已就绪：再次 init 是幂等的，不会感知索引变化（这是面板需要 rescan 的原因）
    fetchMock.setIndex([manifestOf("first-ext"), manifestOf("second-ext")]);
    fetchMock.calls.length = 0;
    await initRuntimeExtensions(options);
    expect(fetchMock.calls).toEqual([]);
    expect(isRuntimeExtensionLoaded("second-ext")).toBe(false);

    fetchMock.calls.length = 0;
    const state = await rescanRuntimeExtensions(options);

    expect(state.status).toBe("ready");
    expect(fetchMock.calls).toEqual([INDEX_URL]);
    expect(listRuntimeExtensions().map(item => item.id)).toEqual([
      "first-ext",
      "second-ext"
    ]);
    expect(getRuntimeExtensionLoadStates().map(item => item.id)).toEqual([
      "first-ext",
      "second-ext"
    ]);

    // 移除扩展后：索引里不再有它，rescan 把内存中的残留卸载
    fetchMock.setIndex([manifestOf("second-ext")]);
    const afterRemove = await rescanRuntimeExtensions(options);

    expect(afterRemove.status).toBe("ready");
    expect(listRuntimeExtensions().map(item => item.id)).toEqual([
      "second-ext"
    ]);
    expect(getExtension("first-ext")).toBeUndefined();
  });

  it("rescan 时索引拉取失败：保留已加载扩展并返回 failed 状态，不卸载任何扩展", async () => {
    const fetchMock = createIndexFetch();
    fetchMock.setIndex([manifestOf("keep-ext")]);
    const { loadModule } = createLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule,
      retryDelaysMs: []
    };
    await initRuntimeExtensions(options);

    fetchMock.failNextRequest();
    const state = await rescanRuntimeExtensions(options);

    expect(state.status).toBe("failed");
    expect(state.error).toContain("HTTP 500");
    expect(isRuntimeExtensionLoaded("keep-ext")).toBe(true);
  });

  it("rescan 中止进行中的初始化，并以新索引重新加载", async () => {
    const fetchMock = createIndexFetch();
    fetchMock.setIndex([manifestOf("slow-ext")]);
    const { loadModule } = createLoadModule();
    const options = {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    };
    const first = initRuntimeExtensions(options);
    expect(getRuntimeExtensionsInitState().status).toBe("loading");

    fetchMock.setIndex([manifestOf("fresh-ext")]);
    const state = await rescanRuntimeExtensions(options);
    await first;

    expect(state.status).toBe("ready");
    expect(isRuntimeExtensionLoaded("fresh-ext")).toBe(true);
  });
});

describe("whenRuntimeExtensionsSettled", () => {
  beforeEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("初始化尚未结束时挂起，结束后返回状态快照（不主动发起初始化）", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchMock = createIndexFetch();
    let settled: string | undefined;
    const pending = whenRuntimeExtensionsSettled().then(state => {
      settled = state.status;
      return state;
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(settled).toBeUndefined();
    expect(fetchMock.calls).toEqual([]);

    fetchMock.setIndex([manifestOf("late-ext")]);
    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule: createLoadModule().loadModule
    });

    const state = await pending;
    expect(state.status).toBe("ready");
  });

  it("初始化失败同样结束等待并返回 failed", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchMock = createIndexFetch();
    fetchMock.failNextRequest();
    const pending = whenRuntimeExtensionsSettled();
    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      retryDelaysMs: []
    });
    expect((await pending).status).toBe("failed");
  });

  it("已就绪或运行时扩展功能关闭时立即返回", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchMock = createIndexFetch();
    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      retryDelaysMs: []
    });
    expect((await whenRuntimeExtensionsSettled()).status).toBe("ready");

    resetRuntimeExtensionsHost();
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "0");
    expect((await whenRuntimeExtensionsSettled()).status).toBe("idle");
  });
});
