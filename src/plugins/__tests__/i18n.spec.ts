import { describe, expect, it } from "vitest";

import {
  ensureLocale,
  i18n,
  localesConfigs,
  mergeExtensionLocales,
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

describe("transformI18n", () => {
  it("解析点分叶子 key 为译文", () => {
    setLocale("zh");
    expect(transformI18n("results.copySuccess")).toBe("复制成功");
    expect(transformI18n("login.logoutSuccess")).toBe("登出成功");
    expect(transformI18n("layout.saveConfigSuccess")).toBeTruthy();
  });

  it("普通含点文本原样返回", () => {
    expect(transformI18n("5.0.2")).toBe("5.0.2");
    expect(transformI18n("a.b.c")).toBe("a.b.c");
  });

  it("对象形态按当前语言取值", () => {
    setLocale("zh");
    expect(transformI18n({ zh: "中文", en: "English" })).toBe("中文");
  });
});

describe("扩展 i18n 词条合并", () => {
  it("zh 合并扩展词条并可解析扩展命名空间", () => {
    setLocale("zh");
    expect(localesConfigs.zh).toHaveProperty("pluginNote");
    expect(i18n.global.te("pluginNote.title")).toBe(true);
    expect(transformI18n("pluginNote.title")).toBe("标题");
    expect(transformI18n("pluginNote.updated_time")).toBe("更新时间");
  });

  it("ensureLocale('en') 合并宿主与扩展 en 词条", async () => {
    await ensureLocale("en");
    setLocale("en");
    expect(transformI18n("pluginNote.title")).toBe("Title");
    expect(transformI18n("pluginNote.content")).toBe("Content");
    setLocale("zh");
  });

  it("无扩展词条时返回空对象且不修改宿主", () => {
    const host = { common: { ok: "是" } };
    const merged = mergeExtensionLocales(host, []);
    expect(merged).toEqual({});
    expect(host).toEqual({ common: { ok: "是" } });
  });

  it("合并多个互不冲突的扩展命名空间", () => {
    const merged = mergeExtensionLocales({ common: { ok: "是" } }, [
      { dir: "src/extensions/a", messages: { alpha: { title: "甲" } } },
      { dir: "src/extensions/b", messages: { beta: { title: "乙" } } }
    ]);
    expect(merged).toEqual({
      alpha: { title: "甲" },
      beta: { title: "乙" }
    });
  });

  it("顶层键与宿主冲突时抛错并包含冲突键与扩展目录", () => {
    expect(() =>
      mergeExtensionLocales({ common: { ok: "是" } }, [
        {
          dir: "src/extensions/conflict-host",
          messages: { common: { title: "冲突" } }
        }
      ])
    ).toThrow(/common.*src\/extensions\/conflict-host/);
  });

  it("顶层键与其它扩展冲突时抛错", () => {
    expect(() =>
      mergeExtensionLocales({}, [
        { dir: "src/extensions/a", messages: { same: { title: "甲" } } },
        { dir: "src/extensions/b", messages: { same: { title: "乙" } } }
      ])
    ).toThrow(/same.*src\/extensions\/b/);
  });
});
