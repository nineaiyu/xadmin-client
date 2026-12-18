import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getExtension, registerExtension, resetExtensions } from "../extension";
import {
  listRuntimeExtensions,
  loadRuntimeExtension,
  resetRuntimeExtensions
} from "../runtime";
import {
  RUNTIME_EXTENSION_ERROR_CODES,
  type RuntimeExtensionManifest
} from "../runtimeManifest";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "../runtimeVersion";
import {
  ENTRY_URL,
  STYLE_URL,
  buildDefinition,
  buildManifest,
  clearDomStyles,
  createFetchMock,
  createLoadModule,
  manifestWithChecksums,
  sha256,
  styleLinks
} from "./runtimeTestUtils";

const CODES = RUNTIME_EXTENSION_ERROR_CODES;

function lazyDefinition(id: string, version?: string) {
  return async () => ({
    default: buildDefinition(id, version ? { version } : {})
  });
}

describe("loadRuntimeExtension 错误码覆盖", () => {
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

  it("非法裸清单传入返回 001 而非抛错，保留可读 id / version", async () => {
    const bad = {
      schemaVersion: 1,
      id: "acme-crm",
      version: "1.0.0"
    } as RuntimeExtensionManifest;
    const result = await loadRuntimeExtension(bad, {
      verifyChecksums: false,
      loadModule: lazyDefinition("acme-crm")
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.invalidManifest);
    expect(result.id).toBe("acme-crm");
    expect(result.version).toBe("1.0.0");
    expect(result.error).toMatch(/扩展清单不合法/);
    expect(getExtension("acme-crm")).toBeUndefined();
  });

  it("清单路径不安全与编码穿越分别返回 002", async () => {
    const unsafe = {
      schemaVersion: 1,
      id: "acme-crm",
      name: "Acme",
      version: "1.0.0",
      entry: "/abs.js"
    } as RuntimeExtensionManifest;
    const badPath = await loadRuntimeExtension(unsafe);
    expect(badPath.code).toBe(CODES.invalidPath);

    const encoded = buildManifest({ entry: "%2e%2e/%2e%2e/evil.js" });
    const traversed = await loadRuntimeExtension(encoded, {
      verifyChecksums: false,
      loadModule: lazyDefinition("acme-crm")
    });
    expect(traversed.code).toBe(CODES.invalidPath);
    expect(getExtension("acme-crm")).toBeUndefined();

    const valid = buildManifest();
    const badBase = await loadRuntimeExtension(valid, {
      verifyChecksums: false,
      baseUrl: "https://cdn.example.com/ext?x=1",
      loadModule: lazyDefinition("acme-crm")
    });
    expect(badBase.code).toBe(CODES.invalidPath);
  });

  it("host / sdk 不兼容与非法范围返回 003，且不调用注入器", async () => {
    const loadModule = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });
    const hostMismatch = await loadRuntimeExtension(
      buildManifest({ styles: ["style.css"], host: "^6" }),
      { verifyChecksums: false, loadModule: loadModule.loadModule }
    );
    expect(hostMismatch.code).toBe(CODES.incompatibleVersion);
    expect(hostMismatch.error).toContain(
      `host=${DEFAULT_RUNTIME_EXTENSION_HOST_VERSION}`
    );
    expect(loadModule.urls).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(0);

    const sdkMismatch = await loadRuntimeExtension(
      buildManifest({ sdk: "^2" }),
      { verifyChecksums: false, loadModule: loadModule.loadModule }
    );
    expect(sdkMismatch.code).toBe(CODES.incompatibleVersion);

    const invalidRange = await loadRuntimeExtension(
      buildManifest({ host: "not-a-range" }),
      { verifyChecksums: false, loadModule: loadModule.loadModule }
    );
    expect(invalidRange.code).toBe(CODES.incompatibleVersion);

    const overridden = await loadRuntimeExtension(
      buildManifest({ host: "^6", sdk: "^2" }),
      {
        verifyChecksums: false,
        hostVersion: "6.0.0",
        sdkVersion: "2",
        loadModule: loadModule.loadModule
      }
    );
    expect(overridden.ok).toBe(true);
  });

  it("动态加载同步 / 异步失败返回 005，不注册也不注入样式", async () => {
    const manifest = buildManifest({ styles: ["style.css"] });
    const asyncFail = createLoadModule({
      [ENTRY_URL]: new Error("network boom")
    });
    const asyncResult = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule: asyncFail.loadModule
    });
    expect(asyncResult.ok).toBe(false);
    expect(asyncResult.code).toBe(CODES.moduleLoadFailed);
    expect(asyncResult.error).toMatch(/network boom/);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);

    const syncFail = (() => {
      throw new Error("sync boom");
    }) as (url: string) => Promise<{ default?: unknown }>;
    const syncResult = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule: syncFail
    });
    expect(syncResult.code).toBe(CODES.moduleLoadFailed);
    expect(syncResult.error).toMatch(/sync boom/);
  });

  it.each([
    ["缺少 default 导出", {}],
    ["default 为 null", { default: null }],
    [
      "定义非法",
      {
        default: {
          id: "acme-crm",
          contributions: { shellSlots: "bad" }
        }
      }
    ],
    ["id 与清单不一致", { default: buildDefinition("other-ext") }],
    [
      "version 与清单不一致",
      { default: buildDefinition("acme-crm", { version: "9.9.9" }) }
    ]
  ])("导出定义 %s 返回 006", async (_label, moduleExports) => {
    const manifest = buildManifest({ styles: ["style.css"] });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: moduleExports
    });
    const result = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule
    });
    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.invalidDefinition);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
    expect(listRuntimeExtensions()).toEqual([]);
  });

  it("已存在外部注册的同 id 扩展返回 007 且保留原注册", async () => {
    registerExtension({ id: "acme-crm", name: "外部扩展" });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });
    const result = await loadRuntimeExtension(
      buildManifest({ styles: ["style.css"] }),
      { verifyChecksums: false, loadModule }
    );
    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.registrationConflict);
    expect(getExtension("acme-crm")?.name).toBe("外部扩展");
    expect(styleLinks("acme-crm")).toHaveLength(0);
    expect(listRuntimeExtensions()).toEqual([]);
  });

  it("动态加载与校验和拉取超时均返回 008", async () => {
    const manifest = buildManifest();
    const hangingLoad = {
      loadModule: () => new Promise<{ default?: unknown }>(() => undefined)
    };
    const loadTimeout = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule: hangingLoad.loadModule,
      timeoutMs: 0
    });
    expect(loadTimeout.code).toBe(CODES.timeout);
    expect(getExtension("acme-crm")).toBeUndefined();

    const checked = manifestWithChecksums();
    const hangingFetch: typeof fetch = () =>
      new Promise<Response>(() => undefined);
    const fetchTimeout = await loadRuntimeExtension(checked.manifest, {
      fetchImpl: hangingFetch,
      loadModule: lazyDefinition("acme-crm"),
      timeoutMs: 0
    });
    expect(fetchTimeout.code).toBe(CODES.timeout);
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
  });

  it("校验和不匹配、拉取失败、HTTP 非 2xx 返回 004", async () => {
    const manifest = buildManifest({
      files: { "entry.js": sha256("other content") }
    });
    const { loadModule, urls } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });
    const mismatch = await loadRuntimeExtension(manifest, {
      fetchImpl: createFetchMock({
        "/api/xadmin/extensions/acme-crm/1.0.0/entry.js": "actual"
      }).fetchImpl,
      loadModule
    });
    expect(mismatch.code).toBe(CODES.checksumMismatch);
    expect(mismatch.error).toMatch(/校验和不匹配/);
    expect(urls).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();

    const notFound = await loadRuntimeExtension(manifest, {
      fetchImpl: createFetchMock({}).fetchImpl,
      loadModule
    });
    expect(notFound.code).toBe(CODES.checksumMismatch);
    expect(notFound.error).toMatch(/HTTP 404/);

    const throwingFetch: typeof fetch = async () => {
      throw new Error("fetch boom");
    };
    const networkFail = await loadRuntimeExtension(manifest, {
      fetchImpl: throwingFetch,
      loadModule
    });
    expect(networkFail.code).toBe(CODES.checksumMismatch);
    expect(networkFail.error).toMatch(/fetch boom/);
  });
});

describe("同 id 版本切换与失败回滚", () => {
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

  function versionManifest(version: string) {
    return buildManifest({ version, styles: ["style.css"] });
  }

  function versionEntryUrl(version: string) {
    return `/api/xadmin/extensions/acme-crm/${version}/entry.js`;
  }

  it("新版本完整成功后替换注册定义与样式 link", async () => {
    const v1 = versionManifest("1.0.0");
    const v2 = versionManifest("2.0.0");
    const { loadModule } = createLoadModule({
      [versionEntryUrl("1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      },
      [versionEntryUrl("2.0.0")]: {
        default: buildDefinition("acme-crm", { version: "2.0.0" })
      }
    });
    expect(
      (await loadRuntimeExtension(v1, { verifyChecksums: false, loadModule }))
        .ok
    ).toBe(true);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([STYLE_URL]);

    const upgraded = await loadRuntimeExtension(v2, {
      verifyChecksums: false,
      loadModule
    });

    expect(upgraded.ok).toBe(true);
    expect(getExtension("acme-crm")?.version).toBe("2.0.0");
    const links = styleLinks("acme-crm").map(link => link.getAttribute("href"));
    expect(links).toEqual(["/api/xadmin/extensions/acme-crm/2.0.0/style.css"]);
    expect(listRuntimeExtensions()).toEqual([
      { id: "acme-crm", version: "2.0.0", manifest: v2 }
    ]);
  });

  it("新版本加载失败保留旧版本注册、样式与已加载表", async () => {
    const v1 = versionManifest("1.0.0");
    const { loadModule } = createLoadModule({
      [versionEntryUrl("1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    expect(
      (await loadRuntimeExtension(v1, { verifyChecksums: false, loadModule }))
        .ok
    ).toBe(true);
    const originalDefinition = getExtension("acme-crm");

    const v2LoadFail = versionManifest("2.0.0");
    const failed = await loadRuntimeExtension(v2LoadFail, {
      verifyChecksums: false,
      loadModule: () => Promise.reject(new Error("v2 load fail"))
    });
    expect(failed.code).toBe(CODES.moduleLoadFailed);

    const v2BadDefinition = versionManifest("2.1.0");
    const badDef = await loadRuntimeExtension(v2BadDefinition, {
      verifyChecksums: false,
      loadModule: () =>
        Promise.resolve({ default: buildDefinition("mismatch-id") })
    });
    expect(badDef.code).toBe(CODES.invalidDefinition);

    const { manifest: v2BadChecksum } = manifestWithChecksums("2.2.0");
    const badChecksum = await loadRuntimeExtension(v2BadChecksum, {
      fetchImpl: createFetchMock({
        [`/api/xadmin/extensions/acme-crm/2.2.0/entry.js`]: "tampered"
      }).fetchImpl,
      loadModule: () => Promise.resolve({ default: buildDefinition() })
    });
    expect(badChecksum.code).toBe(CODES.checksumMismatch);

    expect(getExtension("acme-crm")).toBe(originalDefinition);
    expect(listRuntimeExtensions()).toEqual([
      { id: "acme-crm", version: "1.0.0", manifest: v1 }
    ]);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([STYLE_URL]);
  });

  it("新版本样式注入失败回滚旧注册并清理已注入的新样式（007）", async () => {
    const v1 = buildManifest({ styles: ["style.css"] });
    const v2 = buildManifest({ version: "2.0.0", styles: ["a.css", "b.css"] });
    const injected: string[] = [];
    const removed: string[] = [];
    const injectStyle = (url: string) => {
      if (url.endsWith("b.css")) throw new Error("style inject boom");
      injected.push(url);
    };
    const removeStyle = (url: string) => removed.push(url);
    const { loadModule } = createLoadModule({
      [versionEntryUrl("1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      },
      [versionEntryUrl("2.0.0")]: {
        default: buildDefinition("acme-crm", { version: "2.0.0" })
      }
    });
    expect(
      (
        await loadRuntimeExtension(v1, {
          verifyChecksums: false,
          loadModule,
          injectStyle,
          removeStyle
        })
      ).ok
    ).toBe(true);
    const originalDefinition = getExtension("acme-crm");

    const result = await loadRuntimeExtension(v2, {
      verifyChecksums: false,
      loadModule,
      injectStyle,
      removeStyle
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(CODES.registrationConflict);
    expect(result.error).toMatch(/style inject boom/);
    expect(getExtension("acme-crm")).toEqual(originalDefinition);
    expect(getExtension("acme-crm")?.version).toBe("1.0.0");
    expect(listRuntimeExtensions()).toEqual([
      { id: "acme-crm", version: "1.0.0", manifest: v1 }
    ]);
    expect(injected).toEqual([
      STYLE_URL,
      "/api/xadmin/extensions/acme-crm/2.0.0/a.css"
    ]);
    expect(removed).toEqual(["/api/xadmin/extensions/acme-crm/2.0.0/a.css"]);
  });

  it("同版本重载且样式列表一致时不重复注入样式", async () => {
    const manifest = versionManifest("1.0.0");
    const injected: string[] = [];
    const { loadModule } = createLoadModule({
      [versionEntryUrl("1.0.0")]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    const options = {
      verifyChecksums: false,
      loadModule,
      injectStyle: (url: string) => injected.push(url)
    };
    expect((await loadRuntimeExtension(manifest, options)).ok).toBe(true);
    expect(injected).toEqual([STYLE_URL]);
    const reloaded = await loadRuntimeExtension(manifest, options);
    expect(reloaded.ok).toBe(true);
    expect(injected).toEqual([STYLE_URL]);
  });
});
