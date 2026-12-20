import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerRuntimeExtensionLocale, transformI18n } from "@/plugins/i18n";
import { getExtension } from "../extension";
import {
  listRuntimeExtensions,
  loadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "../runtime";
import { RUNTIME_EXTENSION_ERROR_CODES } from "../runtimeManifest";
import {
  ENTRY_CONTENT,
  ENTRY_URL,
  STYLE_CONTENT,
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

describe("loadRuntimeExtension 成功路径与样式", () => {
  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    clearDomStyles();
  });

  it("无 files / styles 时按注入 loadModule 加载并注册扩展", async () => {
    const manifest = buildManifest();
    const definition = buildDefinition("acme-crm", {
      version: "1.0.0",
      slot: "topbar"
    });
    const { loadModule, urls } = createLoadModule({
      [ENTRY_URL]: { default: definition }
    });
    const result = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule
    });

    expect(result.ok).toBe(true);
    expect(result.id).toBe("acme-crm");
    expect(result.version).toBe("1.0.0");
    expect(result.definition?.id).toBe("acme-crm");
    expect(result.code).toBeUndefined();
    expect(urls).toEqual([ENTRY_URL]);
    expect(getExtension("acme-crm")?.id).toBe("acme-crm");
    expect(styleLinks("acme-crm")).toHaveLength(0);
    expect(listRuntimeExtensions()).toEqual([
      { id: "acme-crm", version: "1.0.0", manifest }
    ]);
  });

  it("声明 files 时逐个拉取并比对 SHA-256，默认注入带标记的 style link", async () => {
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const definition = buildDefinition("acme-crm", { version: "1.0.0" });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: definition }
    });

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok).toBe(true);
    // 入口 / 样式的校验地址均带清单里对应文件的哈希查询串；样式 link 同源带哈希
    const entryDigest = sha256(ENTRY_CONTENT).slice(0, 16);
    const styleDigest = sha256(STYLE_CONTENT).slice(0, 16);
    expect(fetchMock.calls).toEqual([
      `${ENTRY_URL}?v=${entryDigest}`,
      `${STYLE_URL}?v=${styleDigest}`
    ]);
    const links = styleLinks("acme-crm");
    expect(links).toHaveLength(1);
    expect(links[0].rel).toBe("stylesheet");
    expect(links[0].getAttribute("href")).toBe(`${STYLE_URL}?v=${styleDigest}`);
    expect(STYLE_URL.endsWith("style.css")).toBe(true);
  });

  it("styles / locales / files 资产均按各自 SHA-256 加 ?v=<前16位>", async () => {
    const localeContent = JSON.stringify({ styleHashPack: { title: "示例" } });
    const assetContent = "asset-bytes";
    const styleDigest = sha256(STYLE_CONTENT);
    const localeDigest = sha256(localeContent);
    const assetDigest = sha256(assetContent);
    const manifest = buildManifest({
      styles: ["style.css"],
      locales: { "zh-CN": "locales/zh-CN.json" },
      files: {
        "entry.js": sha256(ENTRY_CONTENT),
        "style.css": styleDigest,
        "locales/zh-CN.json": localeDigest,
        "assets/logo.txt": assetDigest
      }
    });
    const fetchMock = createFetchMock({
      [ENTRY_URL]: ENTRY_CONTENT,
      [STYLE_URL]: STYLE_CONTENT,
      "/api/xadmin/extensions/acme-crm/1.0.0/locales/zh-CN.json": localeContent,
      "/api/xadmin/extensions/acme-crm/1.0.0/assets/logo.txt": assetContent
    });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok, result.error).toBe(true);
    const entryDigest = sha256(ENTRY_CONTENT).slice(0, 16);
    expect(fetchMock.calls).toEqual([
      `/api/xadmin/extensions/acme-crm/1.0.0/assets/logo.txt?v=${assetDigest.slice(0, 16)}`,
      `${ENTRY_URL}?v=${entryDigest}`,
      `/api/xadmin/extensions/acme-crm/1.0.0/locales/zh-CN.json?v=${localeDigest.slice(0, 16)}`,
      `${STYLE_URL}?v=${styleDigest.slice(0, 16)}`
    ]);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([`${STYLE_URL}?v=${styleDigest.slice(0, 16)}`]);
  });

  it("样式内容哈希变化时同版本重载的 <link href> 随之变化", async () => {
    const entryDigest = sha256(ENTRY_CONTENT);
    const firstStyleDigest = sha256(STYLE_CONTENT);
    const secondStyleDigest = sha256(`${STYLE_CONTENT}/* v2 */`);
    const firstManifest = buildManifest({
      styles: ["style.css"],
      files: { "entry.js": entryDigest, "style.css": firstStyleDigest }
    });
    const secondManifest = buildManifest({
      styles: ["style.css"],
      files: { "entry.js": entryDigest, "style.css": secondStyleDigest }
    });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });
    const options = { verifyChecksums: false, loadModule };

    expect((await loadRuntimeExtension(firstManifest, options)).ok).toBe(true);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([`${STYLE_URL}?v=${firstStyleDigest.slice(0, 16)}`]);

    expect((await loadRuntimeExtension(secondManifest, options)).ok).toBe(true);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([`${STYLE_URL}?v=${secondStyleDigest.slice(0, 16)}`]);
  });

  it("清单缺 files 对应项时样式地址保持无查询串", async () => {
    const manifest = buildManifest({
      styles: ["style.css", "missing.css"],
      files: { "style.css": sha256(STYLE_CONTENT) }
    });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: {
        default: buildDefinition("acme-crm", { version: "1.0.0" })
      }
    });

    const result = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule
    });

    expect(result.ok, result.error).toBe(true);
    expect(
      styleLinks("acme-crm").map(link => link.getAttribute("href"))
    ).toEqual([
      `${STYLE_URL}?v=${sha256(STYLE_CONTENT).slice(0, 16)}`,
      "/api/xadmin/extensions/acme-crm/1.0.0/missing.css"
    ]);
  });

  it("缺少 files 时拒绝加载，不拉取资产也不执行入口模块", async () => {
    const manifest = buildManifest({ styles: ["style.css"] });
    const fetchMock = createFetchMock({});
    const { loadModule, urls } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch);
    expect(result.error).toContain("files");
    expect(result.error).toContain("entry.js");
    expect(fetchMock.calls).toEqual([]);
    expect(urls).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
  });

  it("files 未覆盖 styles / locales 声明的资产时拒绝加载", async () => {
    const manifest = buildManifest({
      styles: ["style.css"],
      locales: { "zh-CN": "locales/zh-CN.json" },
      files: { "entry.js": sha256(ENTRY_CONTENT) }
    });
    const fetchMock = createFetchMock({});
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(RUNTIME_EXTENSION_ERROR_CODES.checksumMismatch);
    expect(result.error).toContain("style.css");
    expect(result.error).toContain("locales/zh-CN.json");
    expect(fetchMock.calls).toEqual([]);
    expect(getExtension("acme-crm")).toBeUndefined();
  });

  it("verifyChecksums=false 时跳过拉取与校验", async () => {
    const { manifest, routes } = manifestWithChecksums();
    const fetchMock = createFetchMock(routes);
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });

    const result = await loadRuntimeExtension(manifest, {
      fetchImpl: fetchMock.fetchImpl,
      loadModule,
      verifyChecksums: false
    });

    expect(result.ok).toBe(true);
    expect(fetchMock.calls).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(1);
  });

  it("注入 injectStyle / removeStyle 时不操作 DOM", async () => {
    const manifest = buildManifest({ styles: ["style.css"] });
    const injected: Array<[string, string]> = [];
    const removed: Array<[string, string]> = [];
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });

    const result = await loadRuntimeExtension(manifest, {
      verifyChecksums: false,
      loadModule,
      injectStyle: (url, id) => injected.push([url, id]),
      removeStyle: (url, id) => removed.push([url, id])
    });

    expect(result.ok).toBe(true);
    expect(injected).toEqual([[STYLE_URL, "acme-crm"]]);
    expect(removed).toEqual([]);
    expect(styleLinks("acme-crm")).toHaveLength(0);

    unloadRuntimeExtension("acme-crm");
    expect(removed).toEqual([[STYLE_URL, "acme-crm"]]);
    expect(getExtension("acme-crm")).toBeUndefined();
  });
});

describe("unloadRuntimeExtension / listRuntimeExtensions / reset", () => {
  beforeEach(() => {
    clearDomStyles();
    resetRuntimeExtensions();
  });

  afterEach(() => {
    resetRuntimeExtensions();
    clearDomStyles();
  });

  it("unload 移除注册与样式、删除已加载条目，重复调用幂等", async () => {
    const manifest = buildManifest({ styles: ["style.css"] });
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });
    expect(
      (
        await loadRuntimeExtension(manifest, {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    expect(styleLinks("acme-crm")).toHaveLength(1);

    unloadRuntimeExtension("acme-crm");

    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("acme-crm")).toHaveLength(0);
    expect(listRuntimeExtensions()).toEqual([]);
    expect(() => unloadRuntimeExtension("acme-crm")).not.toThrow();
    expect(() => unloadRuntimeExtension("missing")).not.toThrow();
  });

  it("unload 同步注销该扩展注入的 runtime 词条", async () => {
    const { loadModule } = createLoadModule({
      [ENTRY_URL]: { default: buildDefinition() }
    });
    expect(
      (
        await loadRuntimeExtension(buildManifest(), {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    registerRuntimeExtensionLocale("runtime:acme-crm", "zh-CN", {
      runtimeUnloadPack: { title: "扩展文案" }
    });
    expect(transformI18n("runtimeUnloadPack.title")).toBe("扩展文案");

    unloadRuntimeExtension("acme-crm");

    expect(transformI18n("runtimeUnloadPack.title")).toBe(
      "runtimeUnloadPack.title"
    );
  });

  it("listRuntimeExtensions 按 id 排序并返回浅拷贝", async () => {
    const alpha = buildManifest({ id: "beta-ext" });
    const beta = buildManifest({ id: "acme-crm" });
    const { loadModule } = createLoadModule({
      "/api/xadmin/extensions/beta-ext/1.0.0/entry.js": {
        default: buildDefinition("beta-ext")
      },
      [ENTRY_URL]: { default: buildDefinition("acme-crm") }
    });

    expect(
      (
        await loadRuntimeExtension(alpha, {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    expect(
      (await loadRuntimeExtension(beta, { verifyChecksums: false, loadModule }))
        .ok
    ).toBe(true);

    const listed = listRuntimeExtensions();
    expect(listed.map(item => item.id)).toEqual(["acme-crm", "beta-ext"]);
    listed.pop();
    listed[0].version = "9.9.9";
    const again = listRuntimeExtensions();
    expect(again).toHaveLength(2);
    expect(again[0].version).toBe("1.0.0");
    expect(again[0].manifest).toEqual(beta);
    expect(Object.isFrozen(again[0].manifest)).toBe(true);
  });

  it("resetRuntimeExtensions 清空全部注册、样式与已加载表", async () => {
    const alpha = buildManifest({
      id: "beta-ext",
      styles: ["style.css"]
    });
    const beta = buildManifest({
      id: "acme-crm",
      styles: ["style.css"]
    });
    const { loadModule } = createLoadModule({
      "/api/xadmin/extensions/beta-ext/1.0.0/entry.js": {
        default: buildDefinition("beta-ext")
      },
      "/api/xadmin/extensions/acme-crm/1.0.0/entry.js": {
        default: buildDefinition("acme-crm")
      }
    });
    expect(
      (
        await loadRuntimeExtension(alpha, {
          verifyChecksums: false,
          loadModule
        })
      ).ok
    ).toBe(true);
    expect(
      (await loadRuntimeExtension(beta, { verifyChecksums: false, loadModule }))
        .ok
    ).toBe(true);
    expect(styleLinks("beta-ext")).toHaveLength(1);
    expect(styleLinks("acme-crm")).toHaveLength(1);

    resetRuntimeExtensions();

    expect(listRuntimeExtensions()).toEqual([]);
    expect(getExtension("beta-ext")).toBeUndefined();
    expect(getExtension("acme-crm")).toBeUndefined();
    expect(styleLinks("beta-ext")).toHaveLength(0);
    expect(styleLinks("acme-crm")).toHaveLength(0);
    resetRuntimeExtensions();
  });
});
