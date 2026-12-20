import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerRuntimeExtensionLocale, transformI18n } from "@/plugins/i18n";
import { getExtension, resetExtensions } from "../extension";
import {
  getLoadedRuntimeExtension,
  isRuntimeExtensionLoaded,
  listLoadedRuntimeExtensions,
  loadRuntimeExtension,
  reloadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "../runtime";
import { RUNTIME_EXTENSION_ERROR_CODES } from "../runtimeManifest";
import type { RuntimeExtensionManifest } from "../runtimeManifest";
import {
  ENTRY_CONTENT,
  buildDefinition,
  buildManifest,
  clearDomStyles,
  createDeferredFetch,
  createLoadModule,
  manifestWithChecksums,
  sha256,
  styleLinks
} from "./runtimeTestUtils";

const CODES = RUNTIME_EXTENSION_ERROR_CODES;
const INDEX_URL = "/api/xadmin/extensions/index.json";

function updateManifest(
  version: string,
  extra: Record<string, unknown> = {}
): RuntimeExtensionManifest {
  return buildManifest({ version, styles: ["style.css"], ...extra });
}

function entryUrl(id: string, version: string): string {
  return `/api/xadmin/extensions/${id}/${version}/entry.js`;
}

function styleUrl(id: string, version: string): string {
  return `/api/xadmin/extensions/${id}/${version}/style.css`;
}

function flushTasks(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function createGate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void;
  const promise = new Promise<void>(resolve => {
    open = resolve;
  });
  return { promise, open };
}

async function withDeadline<T>(task: Promise<T>, ms = 300): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("队列等待超时")), ms);
      })
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

describe("runtime 扩展取消：AbortSignal 与队列释放", () => {
  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensions();
    resetExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function loadInitial(version = "1.0.0") {
    const manifest = updateManifest(version);
    const { loadModule } = createLoadModule({
      [entryUrl("acme-crm", version)]: {
        default: buildDefinition("acme-crm", { version })
      }
    });
    const result = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule
    });
    expect(result.ok).toBe(true);
  }

  it("unload 中止在途校验和 fetch 请求并返回 cancelled", async () => {
    const { manifest } = manifestWithChecksums("1.0.0");
    const deferred = createDeferredFetch();
    const loads: string[] = [];
    const pending = loadRuntimeExtension(manifest, {
      fetchImpl: deferred.fetchImpl,
      loadModule: async url => {
        loads.push(url);
        return { default: buildDefinition("acme-crm", { version: "1.0.0" }) };
      }
    });
    await flushTasks();
    // 入口的校验地址带清单里的文件哈希查询串
    expect(deferred.calls).toEqual([
      `${entryUrl("acme-crm", "1.0.0")}?v=${sha256(ENTRY_CONTENT).slice(0, 16)}`
    ]);
    expect(deferred.pending).toHaveLength(1);
    expect(deferred.signals[0]?.aborted).toBe(false);

    unloadRuntimeExtension("acme-crm");
    expect(deferred.signals[0]?.aborted).toBe(true);
    const result = await pending;

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.cancelled);
    expect(result.cancelled).toBe(true);
    expect(loads).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(listLoadedRuntimeExtensions()).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(0);
  });

  it("unload 中止 reload 索引 fetch 且不加载入口", async () => {
    await loadInitial("1.0.0");
    const deferred = createDeferredFetch();
    const loads: string[] = [];
    const pending = reloadRuntimeExtension("acme-crm", {
      fetchImpl: deferred.fetchImpl,
      loadModule: async url => {
        loads.push(url);
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    expect(deferred.calls).toEqual([INDEX_URL]);

    unloadRuntimeExtension("acme-crm");
    expect(deferred.signals[0]?.aborted).toBe(true);
    const result = await pending;

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.cancelled);
    expect(result.cancelled).toBe(true);
    expect(loads).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(getLoadedRuntimeExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
  });

  it("外部 signal 中止 reload 返回 cancelled 且保留旧版本与旧词条", async () => {
    await loadInitial("1.0.0");
    registerRuntimeExtensionLocale("runtime:acme-crm", "zh-CN", {
      runtimeAbortPack: { title: "旧词条" }
    });
    expect(transformI18n("runtimeAbortPack.title")).toBe("旧词条");

    const controller = new AbortController();
    const deferred = createDeferredFetch();
    const pending = reloadRuntimeExtension("acme-crm", {
      fetchImpl: deferred.fetchImpl,
      signal: controller.signal,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "2.0.0" })
      })
    });
    await flushTasks();
    expect(deferred.calls).toEqual([INDEX_URL]);

    controller.abort();
    expect(deferred.signals[0]?.aborted).toBe(true);
    const result = await pending;

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.cancelled);
    expect(result.cancelled).toBe(true);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("1.0.0");
    expect(getExtension("acme-crm")?.version).toBe("1.0.0");
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
    expect(transformI18n("runtimeAbortPack.title")).toBe("旧词条");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "1.0.0")]);
    expect(listLoadedRuntimeExtensions().map(item => item.version)).toEqual([
      "1.0.0"
    ]);
  });

  it("unload 中止 reload 词条 fetch 且不写入孤儿词条", async () => {
    await loadInitial("1.0.0");
    registerRuntimeExtensionLocale("runtime:acme-crm", "zh-CN", {
      runtimeReloadAbortPack: { title: "旧词条" }
    });
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const deferred = createDeferredFetch();
    const pending = reloadRuntimeExtension("acme-crm", {
      manifest: updateManifest("2.0.0", {
        locales: { "zh-CN": "locales/zh-CN.json" }
      }),
      verifyChecksums: false,
      fetchImpl: deferred.fetchImpl,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "2.0.0" })
      })
    });
    await flushTasks();
    expect(deferred.calls).toEqual([
      "/api/xadmin/extensions/acme-crm/2.0.0/locales/zh-CN.json"
    ]);

    unloadRuntimeExtension("acme-crm");
    expect(deferred.signals[0]?.aborted).toBe(true);
    const result = await pending;

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.cancelled);
    expect(result.cancelled).toBe(true);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(transformI18n("runtimeReloadAbortPack.title")).toBe(
      "runtimeReloadAbortPack.title"
    );
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("永不 resolve 的 loadModule 在取消后立即结束且不阻塞新操作", async () => {
    const never = new Promise<{ default?: unknown }>(() => undefined);
    const first = loadRuntimeExtension(updateManifest("2.0.0"), {
      verifyChecksums: false,
      loadModule: () => never
    });
    const queued = loadRuntimeExtension(updateManifest("3.0.0"), {
      verifyChecksums: false,
      loadModule: () => never
    });
    await flushTasks();

    unloadRuntimeExtension("acme-crm");
    const [firstResult, queuedResult] = await withDeadline(
      Promise.all([first, queued])
    );
    expect(firstResult.code).toBe(CODES.cancelled);
    expect(firstResult.cancelled).toBe(true);
    expect(queuedResult.code).toBe(CODES.cancelled);
    expect(queuedResult.cancelled).toBe(true);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(listLoadedRuntimeExtensions()).toEqual([]);

    const fresh = await withDeadline(
      reloadRuntimeExtension("acme-crm", {
        verifyChecksums: false,
        manifest: updateManifest("4.0.0"),
        loadModule: async () => ({
          default: buildDefinition("acme-crm", { version: "4.0.0" })
        })
      })
    );
    expect(fresh.ok).toBe(true);
    expect(fresh.version).toBe("4.0.0");
    expect(getExtension("acme-crm")?.version).toBe("4.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("4.0.0");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "4.0.0")]);
  });

  it("同 id 队列在取消后仍保持正常操作串行推进", async () => {
    await loadInitial("1.0.0");
    const gate = createGate();
    const first = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: updateManifest("2.0.0"),
      loadModule: async () => {
        await gate.promise;
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    unloadRuntimeExtension("acme-crm");
    const second = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: updateManifest("3.0.0"),
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "3.0.0" })
      })
    });
    const third = loadRuntimeExtension(updateManifest("4.0.0"), {
      verifyChecksums: false,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "4.0.0" })
      })
    });
    gate.open();
    const [firstResult, secondResult, thirdResult] = await withDeadline(
      Promise.all([first, second, third])
    );
    expect(firstResult.code).toBe(CODES.cancelled);
    expect(secondResult.ok).toBe(true);
    expect(secondResult.version).toBe("3.0.0");
    expect(thirdResult.ok).toBe(true);
    expect(thirdResult.version).toBe("4.0.0");
    expect(getExtension("acme-crm")?.version).toBe("4.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("4.0.0");
  });

  it("无 AbortController 环境降级为代次取消，加载与后续操作仍正常", async () => {
    vi.stubGlobal("AbortController", undefined);
    const gate = createGate();
    const pending = loadRuntimeExtension(updateManifest("2.0.0"), {
      verifyChecksums: false,
      loadModule: async () => {
        await gate.promise;
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    unloadRuntimeExtension("acme-crm");
    gate.open();
    const cancelled = await withDeadline(pending);
    expect(cancelled.code).toBe(CODES.cancelled);
    expect(cancelled.cancelled).toBe(true);
    expect(getExtension("acme-crm")).toBeUndefined();

    const fresh = await withDeadline(
      reloadRuntimeExtension("acme-crm", {
        verifyChecksums: false,
        manifest: updateManifest("3.0.0"),
        loadModule: async () => ({
          default: buildDefinition("acme-crm", { version: "3.0.0" })
        })
      })
    );
    expect(fresh.ok).toBe(true);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("3.0.0");
  });
});
