import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExtension, resetExtensions } from "@/sdk/plugin/extension";
import {
  listRuntimeExtensions,
  resetRuntimeExtensions
} from "@/sdk/plugin/runtime";
import {
  initRuntimeExtensions,
  isRuntimeExtensionsEnabled,
  resetRuntimeExtensionsHost
} from "../runtimeExtensions";
import { DEFAULT_RUNTIME_EXTENSION_HOST_VERSION } from "@/sdk/plugin/runtimeVersion";
import { ensureLocale, i18n, transformI18n } from "@/plugins/i18n";

/** legacy:false 下 global.locale 为 WritableComputedRef，需写 .value 才能真实切换语言 */
function setLocale(locale: string) {
  const target = i18n.global.locale;
  if (typeof target === "string") {
    i18n.global.locale = locale;
  } else {
    target.value = locale;
  }
}

const INDEX_URL = "/api/xadmin/extensions/index.json";
const ENTRY_URL = "/api/xadmin/extensions/acme-crm/1.0.0/entry.js";
const STYLE_URL = "/api/xadmin/extensions/acme-crm/1.0.0/style.css";

const VALID_MANIFEST = {
  schemaVersion: 1,
  id: "acme-crm",
  name: "Acme CRM",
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

function createIndexFetch(routes: Record<string, unknown | Error>): {
  fetchImpl: typeof fetch;
  calls: string[];
} {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input: RequestInfo | URL) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls.push(url);
    const entry = routes[url];
    if (entry === undefined) return jsonResponse({ detail: "missing" }, 404);
    if (entry instanceof Error) throw entry;
    return jsonResponse(entry);
  };
  return { fetchImpl, calls };
}

function stubExtensionDomStyles(): void {
  for (const link of Array.from(
    document.querySelectorAll("link[data-xadmin-runtime-ext]")
  )) {
    link.remove();
  }
}

describe("initRuntimeExtensions 宿主接入", () => {
  beforeEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    stubExtensionDomStyles();
  });

  afterEach(() => {
    resetRuntimeExtensionsHost();
    resetRuntimeExtensions();
    resetExtensions();
    stubExtensionDomStyles();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("开关显式为 0 / false 时立即返回且不发起任何 fetch", async () => {
    for (const value of ["0", "false", "FALSE", " false "]) {
      vi.stubEnv("VITE_RUNTIME_EXTENSIONS", value);
      const fetchImpl = vi.fn<typeof fetch>();
      await initRuntimeExtensions({ fetchImpl });
      expect(fetchImpl).not.toHaveBeenCalled();
    }
    expect(listRuntimeExtensions()).toEqual([]);
  });

  it("开关默认开启：未设置 / 空串 / 1 / true 均按开启处理", async () => {
    expect(isRuntimeExtensionsEnabled({})).toBe(true);
    expect(isRuntimeExtensionsEnabled({ VITE_RUNTIME_EXTENSIONS: "" })).toBe(
      true
    );
    expect(isRuntimeExtensionsEnabled({ VITE_RUNTIME_EXTENSIONS: "1" })).toBe(
      true
    );
    expect(
      isRuntimeExtensionsEnabled({ VITE_RUNTIME_EXTENSIONS: "true" })
    ).toBe(true);
    expect(isRuntimeExtensionsEnabled({ VITE_RUNTIME_EXTENSIONS: "0" })).toBe(
      false
    );
    expect(
      isRuntimeExtensionsEnabled({ VITE_RUNTIME_EXTENSIONS: "false" })
    ).toBe(false);

    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "");
    const fetchMock = createIndexFetch({ [INDEX_URL]: { extensions: [] } });
    await initRuntimeExtensions({ fetchImpl: fetchMock.fetchImpl });
    expect(fetchMock.calls).toEqual([INDEX_URL]);
  });

  it("开关为 1 时拉取 index 并逐个加载扩展", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [VALID_MANIFEST] }
    });
    const loadedUrls: string[] = [];
    const loadModule = async (url: string) => {
      loadedUrls.push(url);
      return { default: { id: "acme-crm", version: "1.0.0" } };
    };

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(fetchMock.calls).toEqual([INDEX_URL]);
    expect(loadedUrls).toEqual([ENTRY_URL]);
    expect(getExtension("acme-crm")?.version).toBe("1.0.0");
    expect(listRuntimeExtensions().map(item => item.id)).toEqual(["acme-crm"]);
    const links = Array.from(
      document.querySelectorAll('link[data-xadmin-runtime-ext="acme-crm"]')
    );
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe(STYLE_URL);
  });

  it("清单声明 locales 时按 index → 词条 → 入口模块顺序拉取并注册到 i18n", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const manifest = {
      ...VALID_MANIFEST,
      id: "acme-locale",
      locales: {
        "zh-CN": "locales/zh-CN.json",
        en: "locales/en.json"
      }
    };
    const entryUrl = "/api/xadmin/extensions/acme-locale/1.0.0/entry.js";
    const zhUrl = "/api/xadmin/extensions/acme-locale/1.0.0/locales/zh-CN.json";
    const enUrl = "/api/xadmin/extensions/acme-locale/1.0.0/locales/en.json";
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [manifest] },
      [zhUrl]: { acmeLocalePack: { title: "示例扩展" } },
      [enUrl]: { acmeLocalePack: { title: "Sample Extension" } }
    });
    const events: string[] = [];
    const fetchImpl: typeof fetch = async input => {
      events.push(`fetch:${String(input)}`);
      return fetchMock.fetchImpl(input);
    };
    const loadModule = async (url: string) => {
      events.push(`module:${url}`);
      return { default: { id: "acme-locale", version: "1.0.0" } };
    };

    await initRuntimeExtensions({
      verifyChecksums: false,
      fetchImpl,
      loadModule
    });

    expect(events).toEqual([
      `fetch:${INDEX_URL}`,
      `fetch:${zhUrl}`,
      `fetch:${enUrl}`,
      `module:${entryUrl}`
    ]);
    expect(getExtension("acme-locale")?.id).toBe("acme-locale");

    await ensureLocale("en");
    setLocale("zh");
    expect(transformI18n("acmeLocalePack.title")).toBe("示例扩展");
    setLocale("en");
    expect(transformI18n("acmeLocalePack.title")).toBe("Sample Extension");
    setLocale("zh");
  });

  it("词条拉取失败时跳过该扩展，不留下半成品", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const manifest = {
      ...VALID_MANIFEST,
      id: "acme-locale-missing",
      locales: { "zh-CN": "locales/zh-CN.json" }
    };
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [manifest] }
    });
    let moduleLoads = 0;
    const loadModule = async () => {
      moduleLoads += 1;
      return { default: { id: "acme-locale-missing", version: "1.0.0" } };
    };

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl: fetchMock.fetchImpl,
        loadModule
      })
    ).resolves.toBeUndefined();

    expect(fetchMock.calls).toEqual([
      INDEX_URL,
      "/api/xadmin/extensions/acme-locale-missing/1.0.0/locales/zh-CN.json"
    ]);
    expect(moduleLoads).toBe(0);
    expect(getExtension("acme-locale-missing")).toBeUndefined();
    expect(
      warnSpy.mock.calls.some(call =>
        String(call[0]).includes("acme-locale-missing")
      )
    ).toBe(true);
  });

  it("词条注册冲突时回滚扩展加载；语言不受支持只告警，不影响扩展加载", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const conflictManifest = {
      ...VALID_MANIFEST,
      id: "acme-locale-conflict",
      locales: { "zh-CN": "locales/zh-CN.json" }
    };
    const langManifest = {
      ...VALID_MANIFEST,
      id: "acme-locale-lang",
      locales: { fr: "locales/fr.json" }
    };
    const conflictUrl =
      "/api/xadmin/extensions/acme-locale-conflict/1.0.0/locales/zh-CN.json";
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [conflictManifest, langManifest] },
      [conflictUrl]: { commonLabels: { title: "冲突" } }
    });
    const loadModule = async (url: string) =>
      url.includes("/acme-locale-conflict/")
        ? { default: { id: "acme-locale-conflict", version: "1.0.0" } }
        : { default: { id: "acme-locale-lang", version: "1.0.0" } };

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl: fetchMock.fetchImpl,
        loadModule
      })
    ).resolves.toBeUndefined();

    expect(fetchMock.calls).toEqual([INDEX_URL, conflictUrl]);
    expect(getExtension("acme-locale-conflict")).toBeUndefined();
    expect(getExtension("acme-locale-lang")?.id).toBe("acme-locale-lang");
    setLocale("zh");
    // 冲突词条（顶层 commonLabels 与宿主同名）未被写入 i18n，坏 locale 不残留。
    expect(transformI18n("commonLabels.title")).not.toBe("冲突");
    const warned = warnSpy.mock.calls.map(call => String(call[0])).join("\n");
    expect(warned).toContain("acme-locale-conflict");
    expect(warned).toContain("已回滚该扩展加载");
    expect(warned).toContain("acme-locale-lang");
  });

  it("词条预取成功但入口加载失败时不注册词条（不留半成品）", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const manifest = {
      ...VALID_MANIFEST,
      id: "acme-locale-loadfail",
      locales: { "zh-CN": "locales/zh-CN.json" }
    };
    const zhUrl =
      "/api/xadmin/extensions/acme-locale-loadfail/1.0.0/locales/zh-CN.json";
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [manifest] },
      [zhUrl]: { acmeLocaleLoadFailPack: { title: "不应注册" } }
    });
    const loadModule = async () => {
      throw new Error("入口加载失败");
    };

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl: fetchMock.fetchImpl,
        loadModule
      })
    ).resolves.toBeUndefined();

    expect(fetchMock.calls).toEqual([INDEX_URL, zhUrl]);
    expect(getExtension("acme-locale-loadfail")).toBeUndefined();
    setLocale("zh");
    expect(transformI18n("acmeLocaleLoadFailPack.title")).not.toBe("不应注册");
    expect(
      warnSpy.mock.calls.some(call =>
        String(call[0]).includes("acme-locale-loadfail")
      )
    ).toBe(true);
  });

  it("带 locales 重复调用幂等：索引与词条只拉取一次", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const manifest = {
      ...VALID_MANIFEST,
      id: "acme-locale-idem",
      locales: { "zh-CN": "locales/zh-CN.json" }
    };
    const zhUrl =
      "/api/xadmin/extensions/acme-locale-idem/1.0.0/locales/zh-CN.json";
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [manifest] },
      [zhUrl]: { acmeLocaleIdemPack: { title: "幂等词条" } }
    });
    let moduleLoads = 0;
    const loadModule = async () => {
      moduleLoads += 1;
      return { default: { id: "acme-locale-idem", version: "1.0.0" } };
    };
    const options = {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    };

    await Promise.all([
      initRuntimeExtensions(options),
      initRuntimeExtensions(options)
    ]);
    await initRuntimeExtensions(options);

    expect(fetchMock.calls).toEqual([INDEX_URL, zhUrl]);
    expect(moduleLoads).toBe(1);
    setLocale("zh");
    expect(transformI18n("acmeLocaleIdemPack.title")).toBe("幂等词条");
  });

  it("单个扩展失败只告警，不影响其它扩展加载", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const invalidManifest = { ...VALID_MANIFEST, id: "Bad Id" };
    const failingManifest = {
      ...VALID_MANIFEST,
      id: "fail-ext",
      entry: "entry.js"
    };
    const fetchMock = createIndexFetch({
      [INDEX_URL]: {
        extensions: [invalidManifest, failingManifest, VALID_MANIFEST]
      }
    });
    const loadModule = async (url: string) => {
      if (url.includes("/fail-ext/")) throw new Error("boom");
      return { default: { id: "acme-crm" } };
    };

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl: fetchMock.fetchImpl,
        loadModule
      })
    ).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalled();
    expect(warnSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(getExtension("acme-crm")?.id).toBe("acme-crm");
    expect(getExtension("fail-ext")).toBeUndefined();
  });

  it("重复调用幂等：并发与后续调用只拉取一次索引", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const fetchMock = createIndexFetch({
      [INDEX_URL]: { extensions: [VALID_MANIFEST] }
    });
    let moduleLoads = 0;
    const loadModule = async () => {
      moduleLoads += 1;
      return { default: { id: "acme-crm" } };
    };
    const options = {
      verifyChecksums: false,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    };

    await Promise.all([
      initRuntimeExtensions(options),
      initRuntimeExtensions(options)
    ]);
    await initRuntimeExtensions(options);

    expect(fetchMock.calls).toEqual([INDEX_URL]);
    expect(moduleLoads).toBe(1);
  });

  it("自定义 baseUrl 同步用于索引与扩展资源定位（容忍尾部斜杠）", async () => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const base = "https://cdn.example.com/ext";
    const fetchMock = createIndexFetch({
      [`${base}/index.json`]: {
        extensions: [{ ...VALID_MANIFEST, styles: undefined }]
      }
    });
    const loadedUrls: string[] = [];
    const loadModule = async (url: string) => {
      loadedUrls.push(url);
      return { default: { id: "acme-crm" } };
    };

    await initRuntimeExtensions({
      verifyChecksums: false,
      baseUrl: `${base}/`,
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(fetchMock.calls).toEqual([`${base}/index.json`]);
    expect(loadedUrls).toEqual([`${base}/acme-crm/1.0.0/entry.js`]);
    expect(getExtension("acme-crm")?.id).toBe("acme-crm");
  });

  it.each([
    ["索引请求抛错", new Error("network down"), 0],
    ["索引 HTTP 非 2xx", { detail: "boom" }, 500],
    ["索引形状非法", { extensions: "not-array" }, 0],
    ["索引缺 extensions", {}, 0]
  ])("索引异常 %s 只告警不抛出", async (_label, payload, status) => {
    vi.stubEnv("VITE_RUNTIME_EXTENSIONS", "1");
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const routes: Record<string, unknown | Error> = {
      [INDEX_URL]: payload
    };
    const fetchMock = createIndexFetch(routes);
    const fetchImpl: typeof fetch =
      status === 500
        ? async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url === INDEX_URL) return jsonResponse(payload, 500);
            return fetchMock.fetchImpl(input);
          }
        : fetchMock.fetchImpl;

    await expect(
      initRuntimeExtensions({
        verifyChecksums: false,
        fetchImpl,
        loadModule: async () => ({ default: { id: "acme-crm" } }),
        retryDelaysMs: []
      })
    ).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalled();
    expect(getExtension("acme-crm")).toBeUndefined();
  });
});
