import { describe, expect, it, vi } from "vitest";
import type { Composer } from "vue-i18n";
import { mergeLazyExtensionLocale } from "@/plugins/i18nLocales";

type FreshI18n = typeof import("@/plugins/i18n");

function setLocale(fresh: FreshI18n, locale: string) {
  const target = fresh.i18n.global.locale;
  if (typeof target === "string") {
    fresh.i18n.global.locale = locale;
  } else {
    target.value = locale;
  }
}

describe("源码扩展语言包按需懒加载", () => {
  it("未加载时不进入词条表，ensureExtensionLocale 后 zh/en 均可解析并随语言切换", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    setLocale(fresh, "zh");
    expect(fresh.transformI18n("pluginNote.title")).toBe("pluginNote.title");

    await fresh.ensureExtensionLocale("demo-plugin");
    expect(fresh.transformI18n("pluginNote.title")).toBe("标题");

    await fresh.ensureLocale("en");
    setLocale(fresh, "en");
    expect(fresh.transformI18n("pluginNote.title")).toBe("Title");
    setLocale(fresh, "zh");
    expect(fresh.transformI18n("pluginNote.title")).toBe("标题");
  });

  it("当前语言为 en 时首次 ensure 同时加载 zh 与 en，避免中文源探测缺词", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    await fresh.ensureLocale("en");
    setLocale(fresh, "en");
    await fresh.ensureExtensionLocale("demo-plugin");
    expect(fresh.transformI18n("pluginNote.title")).toBe("Title");
    setLocale(fresh, "zh");
    expect(fresh.transformI18n("pluginNote.title")).toBe("标题");
  });

  it("同扩展并发与重复调用幂等，仅写入一次语言包；未知扩展静默跳过", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    setLocale(fresh, "zh");
    const spy = vi.spyOn(fresh.i18n.global as Composer, "setLocaleMessage");
    await Promise.all([
      fresh.ensureExtensionLocale("demo-plugin"),
      fresh.ensureExtensionLocale("demo-plugin"),
      fresh.ensureExtensionLocale("demo-plugin")
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    await fresh.ensureExtensionLocale("demo-plugin");
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
    await expect(
      fresh.ensureExtensionLocale("not-a-source-extension")
    ).resolves.toBeUndefined();
  });

  it("ensureAllExtensionLocales 一次性预加载全部扩展词条", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    setLocale(fresh, "zh");
    expect(fresh.transformI18n("dashboard.title")).toBe("dashboard.title");
    await Promise.all([
      fresh.ensureAllExtensionLocales(),
      fresh.ensureAllExtensionLocales()
    ]);
    expect(fresh.transformI18n("pluginNote.title")).toBe("标题");
    expect(fresh.transformI18n("dashboard.title")).toBe("仪表盘");
    await fresh.ensureLocale("en");
    setLocale(fresh, "en");
    expect(fresh.transformI18n("dashboard.title")).toBe("Dashboards");
    setLocale(fresh, "zh");
  });

  it("启动期占位静态扩展命名空间：runtime 扩展同名冲突无需先加载扩展即 fail-fast", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    setLocale(fresh, "zh");
    expect(() =>
      fresh.registerRuntimeExtensionLocale("runtime:rt-ext", "zh-CN", {
        pluginNote: { title: "冲突" }
      })
    ).toThrow(/pluginNote.*runtime:rt-ext.*扩展目录/);
    expect(() =>
      fresh.registerRuntimeExtensionLocale("runtime:rt-ext", "en", {
        pluginNote: { title: "conflict" }
      })
    ).toThrow(/pluginNote.*runtime:rt-ext.*扩展目录/);

    fresh.registerRuntimeExtensionLocale("runtime:rt-ok", "zh-CN", {
      runtimeExtensionPack: { title: "运行时词条" }
    });
    expect(fresh.transformI18n("runtimeExtensionPack.title")).toBe(
      "运行时词条"
    );
  });

  it("wrapExtensionRouteDeclarations 在组件加载前确保扩展词条就绪", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    const routeLocales = await import("@/plugins/extensionRouteLocales");
    setLocale(fresh, "zh");
    const seen: string[] = [];
    const routeModule = {
      default: [
        {
          path: "/demo",
          meta: { title: "pluginNote.title" },
          component: async () => {
            seen.push(fresh.transformI18n("pluginNote.title"));
            return { name: "Demo" };
          }
        }
      ]
    };
    const wrapped = routeLocales.wrapExtensionRouteDeclarations(
      routeModule,
      "demo-plugin"
    );
    expect(fresh.transformI18n("pluginNote.title")).toBe("pluginNote.title");
    const routes = wrapped.default as Array<{
      component: () => Promise<unknown>;
    }>;
    await routes[0].component();
    expect(seen).toEqual(["标题"]);
  });
});

describe("mergeLazyExtensionLocale 增量冲突检测", () => {
  it("与宿主或其它扩展命名空间冲突时 fail-fast", () => {
    expect(() =>
      mergeLazyExtensionLocale(
        { common: { ok: "是" } },
        { dir: "src/extensions/x", messages: { common: { title: "冲突" } } },
        { lang: "zh-CN", ownerOf: () => "宿主 locales/zh-CN.yaml" }
      )
    ).toThrow(/common.*zh-CN.*扩展目录 src\/extensions\/x.*宿主/);

    expect(() =>
      mergeLazyExtensionLocale(
        {},
        { dir: "src/extensions/x", messages: { shared: { title: "冲突" } } },
        { lang: "en", ownerOf: () => "扩展目录 src/extensions/y" }
      )
    ).toThrow(
      /shared.*en.*扩展目录 src\/extensions\/x.*扩展目录 src\/extensions\/y/
    );
  });

  it("本扩展预留命名空间放行，无冲突时合并但不修改原对象", () => {
    const base = { host: { ok: "是" } };
    const merged = mergeLazyExtensionLocale(
      base,
      { dir: "src/extensions/x", messages: { xPack: { title: "扩展" } } },
      {
        ownerOf: key =>
          key === "xPack" ? "扩展目录 src/extensions/x" : undefined
      }
    );
    expect(merged).toEqual({ host: { ok: "是" }, xPack: { title: "扩展" } });
    expect(base).toEqual({ host: { ok: "是" } });
  });
});
