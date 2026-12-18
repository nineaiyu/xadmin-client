import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import {
  defineExtension,
  getExtension,
  listExtensions,
  registerExtension,
  resetExtensions,
  unregisterExtension
} from "../extension";
import type { ExtensionDefinition, ExtensionPageComponent } from "../extension";
import { getRegisteredPage } from "../extensionRegistry";
import {
  loadRuntimeExtension,
  reloadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "../runtime";
import {
  buildManifest,
  clearDomStyles,
  createLoadModule
} from "./runtimeTestUtils";

const defineRaw = (def: unknown) => defineExtension(def as ExtensionDefinition);
const registerRaw = (def: unknown) =>
  registerExtension(def as ExtensionDefinition);

const pageComponent = (name: string) =>
  defineComponent({ name, render: () => h("div") });

function entryUrl(id: string, version: string): string {
  return `/api/xadmin/extensions/${id}/${version}/entry.js`;
}

afterEach(() => {
  resetExtensions();
});

describe("defineExtension pages 校验", () => {
  it("合法页面（同步组件与加载器）保留并冻结副本", () => {
    const syncPage = pageComponent("SyncPage");
    const loader: ExtensionPageComponent = async () => ({
      default: pageComponent("LoadedPage")
    });
    const pages: Record<string, ExtensionPageComponent> = {
      "extensions/acme/index": syncPage,
      "runtime:acme/detail": loader
    };
    const def = defineExtension({ id: "pages-ok", pages });

    expect(Object.isFrozen(def)).toBe(true);
    expect(Object.isFrozen(def.pages)).toBe(true);
    expect(def.pages?.["extensions/acme/index"]).toBe(syncPage);
    expect(def.pages?.["runtime:acme/detail"]).toBe(loader);

    // 原始入参后续变更不影响冻结副本
    pages["extensions/acme/late"] = syncPage;
    delete pages["extensions/acme/index"];
    expect(def.pages?.["extensions/acme/index"]).toBe(syncPage);
    expect(def.pages?.["extensions/acme/late"]).toBeUndefined();
  });

  it("未声明 pages 时定义形状与旧行为一致", () => {
    const def = defineExtension({ id: "no-pages", name: "无页面" });
    expect(def.id).toBe("no-pages");
    expect(def.name).toBe("无页面");
    expect(def.pages).toBeUndefined();
    expect(Object.isFrozen(def)).toBe(true);
  });

  it.each([
    ["字符串", "x"],
    ["数组", []],
    ["null", null],
    ["数字", 1]
  ])("pages 为 %s 抛错且不注册", (_label, pages) => {
    expect(() => defineRaw({ id: "bad-pages", pages })).toThrow(
      /extension 定义不合法：pages 必须是对象/
    );
    expect(() => registerRaw({ id: "bad-pages", pages })).toThrow(
      /extension 定义不合法：pages 必须是对象/
    );
    expect(getExtension("bad-pages")).toBeUndefined();
    expect(listExtensions()).toHaveLength(0);
  });

  it.each([
    ["空串", ""],
    ["大写", "Acme/page"],
    ["前导斜杠", "/extensions/acme/page"],
    ["路径穿越", "extensions/../evil"],
    ["含查询串", "extensions/acme/page?x=1"],
    ["含片段", "extensions/acme/page#frag"],
    ["前导空白", " extensions/acme/page"]
  ])("pages 键 %s 抛错且不注册", (_label, key) => {
    const page = pageComponent("BadKeyPage");
    expect(() => defineRaw({ id: "bad-key", pages: { [key]: page } })).toThrow(
      /extension 定义不合法：pages 键不合法/
    );
    expect(() =>
      registerRaw({ id: "bad-key", pages: { [key]: page } })
    ).toThrow(/extension 定义不合法：pages 键不合法/);
    expect(getExtension("bad-key")).toBeUndefined();
    expect(listExtensions()).toHaveLength(0);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["字符串", "component"],
    ["数字", 1],
    ["布尔", true]
  ])("pages 值 %s 抛错且不注册", (_label, value) => {
    expect(() =>
      defineRaw({ id: "bad-value", pages: { "extensions/acme/page": value } })
    ).toThrow(/extension 定义不合法：pages\["extensions\/acme\/page"\]/);
    expect(() =>
      registerRaw({ id: "bad-value", pages: { "extensions/acme/page": value } })
    ).toThrow(/extension 定义不合法：pages\["extensions\/acme\/page"\]/);
    expect(getExtension("bad-value")).toBeUndefined();
    expect(listExtensions()).toHaveLength(0);
  });
});

describe("getRegisteredPage 查询与清理", () => {
  it("精确匹配优先，并按归一化 key 命中变体", () => {
    const indexPage = pageComponent("AcmeIndex");
    const detailPage = pageComponent("AcmeDetail");
    registerExtension({
      id: "acme-pages",
      pages: {
        "extensions/acme/index": indexPage,
        "extensions/acme/detail": detailPage
      }
    });

    expect(getRegisteredPage("extensions/acme/index")).toBe(indexPage);
    expect(getRegisteredPage("extensions/acme/detail")).toBe(detailPage);
    expect(getRegisteredPage("/src/extensions/acme/index.vue")).toBe(indexPage);
    expect(getRegisteredPage("extensions/acme/index.vue")).toBe(indexPage);
    expect(getRegisteredPage("extensions/acme")).toBe(indexPage);
    expect(getRegisteredPage("@/extensions/acme/detail")).toBe(detailPage);
    expect(getRegisteredPage("extensions/other")).toBeUndefined();
    expect(getRegisteredPage("")).toBeUndefined();
    expect(getRegisteredPage("   ")).toBeUndefined();
  });

  it("加载器按原引用返回，不提前执行", async () => {
    let calls = 0;
    const loader = async () => {
      calls += 1;
      return { default: pageComponent("LazyPage") };
    };
    registerExtension({
      id: "acme-loader",
      pages: { "runtime:acme/lazy": loader }
    });

    expect(getRegisteredPage("runtime:acme/lazy")).toBe(loader);
    expect(calls).toBe(0);
    await loader();
    expect(calls).toBe(1);
  });

  it("卸载 / 重置后查询返回 undefined", () => {
    const page = pageComponent("DropPage");
    registerExtension({
      id: "acme-drop",
      pages: { "extensions/acme/drop": page }
    });
    expect(getRegisteredPage("extensions/acme/drop")).toBe(page);

    unregisterExtension("acme-drop");
    expect(getRegisteredPage("extensions/acme/drop")).toBeUndefined();

    registerExtension({
      id: "acme-drop",
      pages: { "extensions/acme/drop": page }
    });
    resetExtensions();
    expect(getRegisteredPage("extensions/acme/drop")).toBeUndefined();
  });
});

describe("runtime 扩展热重载与页面注册表", () => {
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

  const v1Page = pageComponent("AcmePageV1");
  const v2Page = pageComponent("AcmePageV2");

  function definition(version: string, page: ExtensionPageComponent) {
    return {
      id: "acme-crm",
      version,
      pages: { "extensions/acme-crm/page": page }
    };
  }

  it("加载后可查询，重载替换为新页面，重载失败保留旧页面，卸载后失效", async () => {
    const v1 = buildManifest({ version: "1.0.0" });
    const loaded = await loadRuntimeExtension(v1, {
      verifyChecksums: false,
      loadModule: createLoadModule({
        [entryUrl("acme-crm", "1.0.0")]: {
          default: definition("1.0.0", v1Page)
        }
      }).loadModule
    });
    expect(loaded.ok).toBe(true);
    expect(getRegisteredPage("extensions/acme-crm/page")).toBe(v1Page);

    const v2 = buildManifest({ version: "2.0.0" });
    const reloaded = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: v2,
      loadModule: createLoadModule({
        [entryUrl("acme-crm", "2.0.0")]: {
          default: definition("2.0.0", v2Page)
        }
      }).loadModule
    });
    expect(reloaded.ok).toBe(true);
    expect(getRegisteredPage("extensions/acme-crm/page")).toBe(v2Page);

    // 重载失败：旧版本保持可用（页面仍指向 v2）
    const failed = await reloadRuntimeExtension("acme-crm", {
      verifyChecksums: false,
      manifest: buildManifest({ version: "3.0.0" }),
      loadModule: async () => {
        throw new Error("网络中断");
      }
    });
    expect(failed.ok).toBe(false);
    expect(getRegisteredPage("extensions/acme-crm/page")).toBe(v2Page);

    unloadRuntimeExtension("acme-crm");
    expect(getRegisteredPage("extensions/acme-crm/page")).toBeUndefined();
  });
});
