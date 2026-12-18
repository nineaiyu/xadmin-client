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
  buildDefinition,
  buildManifest,
  clearDomStyles,
  createFetchMock,
  createLoadModule,
  mockResponse,
  styleLinks
} from "./runtimeTestUtils";

const CODES = RUNTIME_EXTENSION_ERROR_CODES;
const INDEX_URL = "/api/xadmin/extensions/index.json";

function indexBody(extensions: unknown[]): string {
  return JSON.stringify({ extensions });
}

function entryUrl(id: string, version: string): string {
  return `/api/xadmin/extensions/${id}/${version}/entry.js`;
}

function styleUrl(id: string, version: string): string {
  return `/api/xadmin/extensions/${id}/${version}/style.css`;
}

function versionManifest(
  version: string,
  extra: Record<string, unknown> = {}
): RuntimeExtensionManifest {
  return buildManifest({ version, styles: ["style.css"], ...extra });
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

describe("unload 与在途 / 排队操作的代次取消", () => {
  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensions();
    resetExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
  });

  async function loadInitial(version = "1.0.0") {
    const manifest = versionManifest(version);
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

  it("unload 取消执行中与排队的 reload，不留下注册 / 样式 / 已加载表", async () => {
    await loadInitial("1.0.0");
    const gate = createGate();
    const loads: string[] = [];
    const loadModule = async (url: string) => {
      loads.push(url);
      await gate.promise;
      return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
    };
    const inFlight = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("2.0.0"),
      loadModule
    });
    const queued = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("3.0.0"),
      loadModule
    });
    await flushTasks();
    expect(loads).toEqual([entryUrl("acme-crm", "2.0.0")]);

    unloadRuntimeExtension("acme-crm");
    gate.open();
    const [inFlightResult, queuedResult] = await Promise.all([
      inFlight,
      queued
    ]);

    expect(inFlightResult.ok).toBe(false);
    expect(inFlightResult.code).toBe(CODES.cancelled);
    expect(inFlightResult.cancelled).toBe(true);
    expect(queuedResult.ok).toBe(false);
    expect(queuedResult.code).toBe(CODES.cancelled);
    expect(queuedResult.cancelled).toBe(true);
    expect(loads).toEqual([entryUrl("acme-crm", "2.0.0")]);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(getLoadedRuntimeExtension("acme-crm")).toBeUndefined();
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(false);
    expect(listLoadedRuntimeExtensions()).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(0);
  });

  it("unload 发生在慢索引拉取期间时取消 reload 且不加载入口", async () => {
    await loadInitial("1.0.0");
    const gate = createGate();
    const fetchCalls: string[] = [];
    const fetchImpl: typeof fetch = async input => {
      fetchCalls.push(String(input));
      await gate.promise;
      return mockResponse(indexBody([versionManifest("2.0.0")]));
    };
    const loads: string[] = [];
    const pending = reloadRuntimeExtension("acme-crm", {
      fetchImpl,
      loadModule: async url => {
        loads.push(url);
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    expect(fetchCalls).toEqual([INDEX_URL]);

    unloadRuntimeExtension("acme-crm");
    gate.open();
    const result = await pending;

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.cancelled);
    expect(result.cancelled).toBe(true);
    expect(loads).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(getLoadedRuntimeExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
  });

  it("unload 发生在慢 import 期间时丢弃结果，之后的新 reload 仍成功", async () => {
    const gate = createGate();
    const pending = loadRuntimeExtension(versionManifest("2.0.0"), {
      verifyChecksums: false,
      loadModule: async () => {
        await gate.promise;
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    unloadRuntimeExtension("acme-crm");
    gate.open();
    const cancelled = await pending;

    expect(cancelled.ok).toBe(false);
    expect(cancelled.code).toBe(CODES.cancelled);
    expect(cancelled.cancelled).toBe(true);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(listLoadedRuntimeExtensions()).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(0);

    const fresh = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("3.0.0"),
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "3.0.0" })
      })
    });
    expect(fresh.ok).toBe(true);
    expect(fresh.version).toBe("3.0.0");
    expect(getExtension("acme-crm")?.version).toBe("3.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("3.0.0");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "3.0.0")]);
  });

  it("连续 load→unload→reload 序列最终状态与调用顺序一致", async () => {
    const gate = createGate();
    const first = loadRuntimeExtension(versionManifest("2.0.0"), {
      verifyChecksums: false,
      loadModule: async () => {
        await gate.promise;
        return { default: buildDefinition("acme-crm", { version: "2.0.0" }) };
      }
    });
    await flushTasks();
    unloadRuntimeExtension("acme-crm");
    const second = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("3.0.0"),
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "3.0.0" })
      })
    });
    const third = loadRuntimeExtension(versionManifest("4.0.0"), {
      verifyChecksums: false,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "4.0.0" })
      })
    });
    gate.open();
    const [firstResult, secondResult, thirdResult] = await Promise.all([
      first,
      second,
      third
    ]);

    expect(firstResult.code).toBe(CODES.cancelled);
    expect(firstResult.cancelled).toBe(true);
    expect(secondResult.ok).toBe(true);
    expect(secondResult.version).toBe("3.0.0");
    expect(thirdResult.ok).toBe(true);
    expect(thirdResult.version).toBe("4.0.0");
    expect(getExtension("acme-crm")?.version).toBe("4.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("4.0.0");
    expect(listLoadedRuntimeExtensions().map(item => item.version)).toEqual([
      "4.0.0"
    ]);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "4.0.0")]);
  });
});

describe("reloadRuntimeExtension 词条热更新与失败回滚", () => {
  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensions();
    resetExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    resetExtensions();
    clearDomStyles();
    vi.restoreAllMocks();
  });

  it("成功替换旧词条，加载失败或词条预取失败保留旧版本与旧词条", async () => {
    const { loadModule } = createLoadModule({
      [entryUrl("acme-crm", "1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    expect(
      (
        await loadRuntimeExtension(versionManifest("1.0.0"), {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    registerRuntimeExtensionLocale("runtime:acme-crm", "zh-CN", {
      runtimeReloadPack: { title: "旧词条", legacy: "仅旧版" }
    });
    expect(transformI18n("runtimeReloadPack.title")).toBe("旧词条");
    expect(transformI18n("runtimeReloadPack.legacy")).toBe("仅旧版");

    const v2 = versionManifest("2.0.0", {
      locales: { "zh-CN": "locales/zh-CN.json" }
    });
    const fetchV2 = createFetchMock({
      "/api/xadmin/extensions/acme-crm/2.0.0/locales/zh-CN.json":
        JSON.stringify({ runtimeReloadPack: { title: "新词条" } })
    });
    const reloaded = await reloadRuntimeExtension("acme-crm", {
      manifest: v2,
      verifyChecksums: false,
      fetchImpl: fetchV2.fetchImpl,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "2.0.0" })
      })
    });
    expect(reloaded.ok).toBe(true);
    expect(transformI18n("runtimeReloadPack.title")).toBe("新词条");
    expect(transformI18n("runtimeReloadPack.legacy")).toBe(
      "runtimeReloadPack.legacy"
    );
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("2.0.0");

    const v3 = versionManifest("3.0.0", {
      locales: { "zh-CN": "locales/zh-CN.json" }
    });
    const fetchV3 = createFetchMock({
      "/api/xadmin/extensions/acme-crm/3.0.0/locales/zh-CN.json":
        JSON.stringify({ runtimeReloadPack: { title: "不应生效" } })
    });
    const failedLoad = await reloadRuntimeExtension("acme-crm", {
      manifest: v3,
      verifyChecksums: false,
      fetchImpl: fetchV3.fetchImpl,
      loadModule: () => Promise.reject(new Error("v3 load fail"))
    });
    expect(failedLoad.ok).toBe(false);
    expect(transformI18n("runtimeReloadPack.title")).toBe("新词条");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("2.0.0");
    expect(fetchV3.calls).toEqual([
      "/api/xadmin/extensions/acme-crm/3.0.0/locales/zh-CN.json"
    ]);

    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const v4 = versionManifest("4.0.0", {
      locales: { "zh-CN": "locales/zh-CN.json" }
    });
    const failedLocale = await reloadRuntimeExtension("acme-crm", {
      manifest: v4,
      verifyChecksums: false,
      fetchImpl: createFetchMock({}).fetchImpl,
      loadModule: async () => ({
        default: buildDefinition("acme-crm", { version: "4.0.0" })
      })
    });
    expect(failedLocale.ok).toBe(false);
    expect(failedLocale.code).toBe(CODES.moduleLoadFailed);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("2.0.0");
    expect(getExtension("acme-crm")?.version).toBe("2.0.0");
    expect(transformI18n("runtimeReloadPack.title")).toBe("新词条");
  });

  it("新版本已提交但词条注册冲突时返回 partial，不静默丢失", async () => {
    const { loadModule } = createLoadModule({
      [entryUrl("acme-crm", "1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    expect(
      (
        await loadRuntimeExtension(versionManifest("1.0.0"), {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const v2 = versionManifest("2.0.0", {
      locales: { "zh-CN": "locales/zh-CN.json" }
    });
    const fetchV2 = createFetchMock({
      "/api/xadmin/extensions/acme-crm/2.0.0/locales/zh-CN.json":
        JSON.stringify({ runtimeConflictPack: { title: "来自新版本" } })
    });
    const result = await reloadRuntimeExtension("acme-crm", {
      manifest: v2,
      verifyChecksums: false,
      fetchImpl: fetchV2.fetchImpl,
      loadModule: async () => {
        registerRuntimeExtensionLocale("runtime:acme-other", "zh-CN", {
          runtimeConflictPack: { title: "其它扩展占位" }
        });
        return {
          default: buildDefinition("acme-crm", { version: "2.0.0" })
        };
      }
    });
    expect(result.ok).toBe(true);
    expect(result.partial).toBe(true);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("2.0.0");
    expect(transformI18n("runtimeConflictPack.title")).toBe("其它扩展占位");
  });
});
