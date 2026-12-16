import { afterEach, describe, expect, it, vi } from "vitest";
import type { Composer } from "vue-i18n";
import {
  ensureAllModuleLocales,
  ensureLocale,
  ensureModuleLocale,
  i18n,
  mergeModuleLocales,
  transformI18n
} from "@/plugins/i18n";

/** legacy:false 下 global.locale 为 WritableComputedRef，需写 .value 才能真实切换语言 */
function setLocale(locale: string) {
  const target = i18n.global.locale;
  if (typeof target === "string") {
    i18n.global.locale = locale;
  } else {
    target.value = locale;
  }
}

afterEach(() => {
  setLocale("zh");
});

describe("模块 i18n 命名空间懒加载", () => {
  it("模块独占词条在 zh / en 下均可解析（合并结果正确）", async () => {
    setLocale("zh");
    expect(transformI18n("dashboard.moveUp")).toBe("上移卡片");
    expect(transformI18n("aiConfig.retry")).toBe("重试");
    expect(transformI18n("codegen.modelsLoadFailed")).toBe("模型清单加载失败");

    await ensureLocale("en");
    setLocale("en");
    expect(transformI18n("dashboard.moveUp")).toBe("Move card up");
    expect(transformI18n("aiConfig.retry")).toBe("Retry");
    expect(transformI18n("codegen.modelsLoadFailed")).toBe(
      "Failed to load models"
    );
  });

  it("ensureModuleLocale 幂等且并发复用，不重复写入语言包", async () => {
    await ensureAllModuleLocales();
    const spy = vi.spyOn(i18n.global as Composer, "setLocaleMessage");
    await Promise.all([
      ensureModuleLocale("ai"),
      ensureModuleLocale("ai"),
      ensureModuleLocale("ai")
    ]);
    await ensureModuleLocale("analysis");
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("无独占词条或未启用模块静默跳过，不抛错", async () => {
    await expect(ensureModuleLocale("chat")).resolves.toBeUndefined();
    await expect(ensureModuleLocale("not_a_module")).resolves.toBeUndefined();
  });

  it("flat key 缓存随模块词条加载可探测（transformI18n 不回落原始 key）", () => {
    setLocale("zh");
    const translated = transformI18n("systemMonitor.taskHealthTitle");
    expect(translated).not.toBe("systemMonitor.taskHealthTitle");
    expect(translated.length).toBeGreaterThan(0);
  });
});

describe("mergeModuleLocales 冲突 fail-fast", () => {
  it("无冲突时合并新增命名空间且不修改原对象", () => {
    const base = { menus: { title: "菜单" } };
    const merged = mergeModuleLocales(base, "ai", { ai: { ok: "好" } });
    expect(merged).toEqual({ menus: { title: "菜单" }, ai: { ok: "好" } });
    expect(base).toEqual({ menus: { title: "菜单" } });
  });

  it("与宿主或已加载模块同名时抛错并包含键名与来源", () => {
    expect(() =>
      mergeModuleLocales(
        { menus: { title: "菜单" } },
        "ai",
        { menus: { title: "冲突" } },
        {
          lang: "zh-CN",
          ownerOf: () => "宿主 locales/zh-CN.yaml"
        }
      )
    ).toThrow(/menus.*模块 ai.*zh-CN.*宿主 locales\/zh-CN\.yaml/);

    expect(() =>
      mergeModuleLocales(
        { ai: { ok: "好" } },
        "analysis",
        { ai: { ok: "冲突" } },
        { lang: "en", ownerOf: () => "模块 ai" }
      )
    ).toThrow(/ai.*模块 analysis.*en.*模块 ai/);
  });
});
