import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getExtension, resetExtensions } from "../extension";
import {
  getLoadedRuntimeExtension,
  isRuntimeExtensionLoaded,
  listLoadedRuntimeExtensions,
  listRuntimeExtensions,
  loadRuntimeExtension,
  reloadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "../runtime";
import type { ExtensionDefinition } from "../extension";
import { RUNTIME_EXTENSION_ERROR_CODES } from "../runtimeManifest";
import type { RuntimeExtensionManifest } from "../runtimeManifest";
import {
  ENTRY_URL,
  STYLE_URL,
  buildDefinition,
  buildManifest,
  clearDomStyles,
  createFetchMock,
  createLoadModule,
  manifestWithChecksums,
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

describe("reloadRuntimeExtension 热更新", () => {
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
    return { manifest, loadModule };
  }

  it("从索引拉取最新版本清单并完成版本切换（样式与已加载表同步替换）", async () => {
    const { manifest: v1 } = await loadInitial("1.0.0");
    const v2 = versionManifest("2.0.0");
    const fetchMock = createFetchMock({
      [INDEX_URL]: indexBody([v1, v2])
    });
    const loads: string[] = [];
    const multiLoader = async (url: string) => {
      loads.push(url);
      const version = url.includes("/1.0.0/") ? "1.0.0" : "2.0.0";
      return { default: buildDefinition("acme-crm", { version }) };
    };

    const result = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule: multiLoader
    });

    expect(result.ok).toBe(true);
    expect(result.id).toBe("acme-crm");
    expect(result.version).toBe("2.0.0");
    expect(result.definition?.version).toBe("2.0.0");
    expect(fetchMock.calls).toEqual([INDEX_URL]);
    expect(loads).toEqual([entryUrl("acme-crm", "2.0.0")]);
    expect(getExtension("acme-crm")?.version).toBe("2.0.0");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "2.0.0")]);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("2.0.0");
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
    expect(listLoadedRuntimeExtensions().map(item => item.version)).toEqual([
      "2.0.0"
    ]);
  });

  it("options.manifest 直接指定清单时跳过索引并支持同版本内容更新", async () => {
    const { manifest: v1 } = await loadInitial("1.0.0");
    let calls = 0;
    const loadModule = async () => {
      calls += 1;
      const definition: ExtensionDefinition = {
        id: "acme-crm",
        name: "Acme CRM 热更新",
        version: "1.0.0"
      };
      return { default: definition };
    };
    const fetchImpl = (() => {
      throw new Error("不应拉取索引");
    }) as typeof fetch;

    const result = await reloadRuntimeExtension("acme-crm", {
      manifest: v1,
      verifyChecksums: false,
      loadModule,
      fetchImpl
    });

    expect(result.ok).toBe(true);
    expect(calls).toBe(1);
    expect(getExtension("acme-crm")?.name).toBe("Acme CRM 热更新");
    expect(styleLinks("acme-crm")).toHaveLength(1);
  });

  it("未加载过的扩展可从索引直接加载（upsert）", async () => {
    const v1 = versionManifest("1.0.0");
    const fetchMock = createFetchMock({
      [INDEX_URL]: indexBody([v1])
    });
    const { loadModule } = createLoadModule({
      [entryUrl("acme-crm", "1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });

    const result = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok).toBe(true);
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
    expect(getExtension("acme-crm")?.version).toBe("1.0.0");
  });

  it("新版本加载失败保留旧版本注册、样式与已加载表", async () => {
    const { manifest: v1, loadModule } = await loadInitial("1.0.0");
    const originalDefinition = getExtension("acme-crm");
    const v2 = versionManifest("2.0.0");

    const loadFailed = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: v2,
      loadModule: () => Promise.reject(new Error("v2 load fail"))
    });
    expect(loadFailed.ok).toBe(false);
    expect(loadFailed.code).toBe(CODES.moduleLoadFailed);

    const badDefinition = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("2.1.0"),
      loadModule: () =>
        Promise.resolve({ default: buildDefinition("other-ext") })
    });
    expect(badDefinition.code).toBe(CODES.invalidDefinition);

    const { manifest: v3 } = manifestWithChecksums("3.0.0");
    const badChecksum = await reloadRuntimeExtension("acme-crm", {
      manifest: v3,
      fetchImpl: createFetchMock({
        [entryUrl("acme-crm", "3.0.0")]: "tampered"
      }).fetchImpl,
      loadModule: () => Promise.resolve({ default: buildDefinition() })
    });
    expect(badChecksum.code).toBe(CODES.checksumMismatch);

    const incompatible = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("4.0.0", { host: "^9" }),
      loadModule
    });
    expect(incompatible.code).toBe(CODES.incompatibleVersion);

    const timedOut = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("5.0.0"),
      loadModule: () => new Promise<{ default?: unknown }>(() => undefined),
      timeoutMs: 0
    });
    expect(timedOut.code).toBe(CODES.timeout);

    expect(getExtension("acme-crm")).toBe(originalDefinition);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("1.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.manifest).toEqual(v1);
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
    expect(listRuntimeExtensions()).toEqual([
      { id: "acme-crm", version: "1.0.0", manifest: v1 }
    ]);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([STYLE_URL]);
  });

  it("索引与清单异常返回对应错误码且旧版本不受影响", async () => {
    await loadInitial("1.0.0");
    const original = getExtension("acme-crm");

    const invalidId = await reloadRuntimeExtension("Bad Id", {
      verifyChecksums: false
    });
    expect(invalidId.ok).toBe(false);
    expect(invalidId.code).toBe(CODES.invalidManifest);

    const missing = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: createFetchMock({
        [INDEX_URL]: indexBody([])
      }).fetchImpl
    });
    expect(missing.code).toBe(CODES.invalidManifest);
    expect(missing.error).toMatch(/acme-crm/);

    const badShape = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: createFetchMock({
        [INDEX_URL]: JSON.stringify({ extensions: "not-array" })
      }).fetchImpl
    });
    expect(badShape.code).toBe(CODES.invalidManifest);

    const badJson = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: createFetchMock({
        [INDEX_URL]: "not-json"
      }).fetchImpl
    });
    expect(badJson.code).toBe(CODES.invalidManifest);

    const httpError = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: createFetchMock({
        [INDEX_URL]: { body: "boom", status: 500 }
      }).fetchImpl
    });
    expect(httpError.code).toBe(CODES.moduleLoadFailed);

    const networkError = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: (() =>
        Promise.reject(new Error("network down"))) as typeof fetch
    });
    expect(networkError.code).toBe(CODES.moduleLoadFailed);

    const timeout = await reloadRuntimeExtension("acme-crm", {
      fetchImpl: (() => new Promise<Response>(() => undefined)) as typeof fetch,
      timeoutMs: 0
    });
    expect(timeout.code).toBe(CODES.timeout);

    expect(getExtension("acme-crm")).toBe(original);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("1.0.0");
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
  });

  it("只读查询返回副本，unload 幂等且卸载后可再次 reload", async () => {
    await loadInitial("1.0.0");

    const snapshot = getLoadedRuntimeExtension("acme-crm");
    expect(snapshot?.version).toBe("1.0.0");
    snapshot!.version = "9.9.9";
    snapshot!.styleUrls.push("/tmp.css");
    const listed = listLoadedRuntimeExtensions();
    listed[0].version = "9.9.9";
    listed[0].styleUrls.push("/tmp.css");

    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("1.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.styleUrls).toEqual([
      STYLE_URL
    ]);
    expect(listLoadedRuntimeExtensions()[0].version).toBe("1.0.0");

    unloadRuntimeExtension("acme-crm");
    expect(getLoadedRuntimeExtension("acme-crm")).toBeUndefined();
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(false);
    expect(listLoadedRuntimeExtensions()).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
    expect(() => unloadRuntimeExtension("acme-crm")).not.toThrow();
    expect(() => unloadRuntimeExtension("missing")).not.toThrow();

    const v1 = versionManifest("1.0.0");
    const fetchMock = createFetchMock({ [INDEX_URL]: indexBody([v1]) });
    const { loadModule } = createLoadModule({
      [entryUrl("acme-crm", "1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    const reloaded = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });
    expect(reloaded.ok).toBe(true);
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(true);
  });

  it("同 id 并发 reload 串行执行，不产生并发加载与脏状态", async () => {
    await loadInitial("1.0.0");
    const gates: Array<{ promise: Promise<void>; open: () => void }> = [];
    const loadedUrls: string[] = [];
    let active = 0;
    let maxActive = 0;
    const loadModule = async (url: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      loadedUrls.push(url);
      const gate = createGate();
      gates.push(gate);
      await gate.promise;
      active -= 1;
      const version = url.includes("/2.0.0/") ? "2.0.0" : "3.0.0";
      return { default: buildDefinition("acme-crm", { version }) };
    };

    const first = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("2.0.0"),
      loadModule
    });
    const second = reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: versionManifest("3.0.0"),
      loadModule
    });
    await flushTasks();
    expect(gates).toHaveLength(1);
    expect(loadedUrls).toEqual([entryUrl("acme-crm", "2.0.0")]);
    gates[0].open();
    await flushTasks();
    expect(gates).toHaveLength(2);
    expect(loadedUrls).toEqual([
      entryUrl("acme-crm", "2.0.0"),
      entryUrl("acme-crm", "3.0.0")
    ]);
    gates[1].open();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.ok).toBe(true);
    expect(firstResult.version).toBe("2.0.0");
    expect(secondResult.ok).toBe(true);
    expect(secondResult.version).toBe("3.0.0");
    expect(maxActive).toBe(1);
    expect(getExtension("acme-crm")?.version).toBe("3.0.0");
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("3.0.0");
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([styleUrl("acme-crm", "3.0.0")]);
    expect(listLoadedRuntimeExtensions().map(item => item.version)).toEqual([
      "3.0.0"
    ]);
  });

  it("同 id 并发 load 串行化，最终生效后到达版本", async () => {
    const gates: Array<{ promise: Promise<void>; open: () => void }> = [];
    let active = 0;
    let maxActive = 0;
    const loadModule = async (url: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const gate = createGate();
      gates.push(gate);
      await gate.promise;
      active -= 1;
      const version = url.includes("/2.0.0/") ? "2.0.0" : "3.0.0";
      return { default: buildDefinition("acme-crm", { version }) };
    };

    const first = loadRuntimeExtension(versionManifest("2.0.0"), {
      verifyChecksums: false,
      loadModule
    });
    const second = loadRuntimeExtension(versionManifest("3.0.0"), {
      verifyChecksums: false,
      loadModule
    });
    await flushTasks();
    expect(gates).toHaveLength(1);
    gates[0].open();
    await flushTasks();
    expect(gates).toHaveLength(2);
    gates[1].open();

    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.ok).toBe(true);
    expect(secondResult.ok).toBe(true);
    expect(maxActive).toBe(1);
    expect(getLoadedRuntimeExtension("acme-crm")?.version).toBe("3.0.0");
  });
});

describe("reloadRuntimeExtension 入口校验", () => {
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

  it("清单 id 与目标不一致返回 001 且不加载入口", async () => {
    const { loadModule, urls } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition("acme-crm") }
    });
    const result = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: buildManifest({ id: "other-ext" }),
      loadModule
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.invalidManifest);
    expect(result.error).toMatch(/不一致/);
    expect(urls).toEqual([]);
    expect(isRuntimeExtensionLoaded("acme-crm")).toBe(false);
  });
});
