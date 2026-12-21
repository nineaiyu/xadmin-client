import { afterEach, describe, expect, it, vi } from "vitest";
import { computed } from "vue";
import type { Composer } from "vue-i18n";
import {
  ensureAllModuleLocales,
  ensureLocale,
  i18n,
  registerRuntimeExtensionLocale,
  replaceRuntimeExtensionLocales,
  transformI18n,
  unregisterRuntimeExtensionLocales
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

describe("registerRuntimeExtensionLocale 基本行为", () => {
  it("zh 注册后立即生效，transformI18n 命中新增顶层命名空间", () => {
    setLocale("zh");
    registerRuntimeExtensionLocale("runtime:rt-zh", "zh-CN", {
      runtimeZhPack: {
        title: "中文标题",
        nested: { text: "嵌套文案" }
      }
    });

    expect(transformI18n("runtimeZhPack.title")).toBe("中文标题");
    expect(transformI18n("runtimeZhPack.nested.text")).toBe("嵌套文案");
  });

  it("zh 别名与 zh-CN 归一为同一语言：相同内容重复注册幂等", () => {
    setLocale("zh");
    const messages = { runtimeZhAliasPack: { title: "别名中文" } };
    registerRuntimeExtensionLocale("runtime:rt-alias", "zh", messages);
    expect(transformI18n("runtimeZhAliasPack.title")).toBe("别名中文");

    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-alias", "zh-CN", {
        runtimeZhAliasPack: { title: "别名中文" }
      })
    ).not.toThrow();
    expect(transformI18n("runtimeZhAliasPack.title")).toBe("别名中文");
  });

  it("transformI18n 在响应式上下文中随 runtime 词条后注册而更新", () => {
    setLocale("zh");
    const label = computed(() => transformI18n("runtimeReactivePack.title"));
    expect(label.value).toBe("runtimeReactivePack.title");

    registerRuntimeExtensionLocale("runtime:rt-reactive", "zh-CN", {
      runtimeReactivePack: { title: "后注册生效" }
    });
    expect(label.value).toBe("后注册生效");
  });

  it("en 已加载时即时更新，zh 语言包保持各自译文", async () => {
    await ensureLocale("en");
    registerRuntimeExtensionLocale("runtime:rt-en", "zh-CN", {
      runtimeEnPack: { title: "即时中文" }
    });
    setLocale("en");
    registerRuntimeExtensionLocale("runtime:rt-en", "en", {
      runtimeEnPack: { title: "Immediate English" }
    });
    expect(transformI18n("runtimeEnPack.title")).toBe("Immediate English");

    setLocale("zh");
    expect(transformI18n("runtimeEnPack.title")).toBe("即时中文");
  });

  it("同 dir + 同语言内容一致幂等（键顺序无关），不重复写入 Composer", () => {
    const spy = vi.spyOn(i18n.global as Composer, "setLocaleMessage");
    registerRuntimeExtensionLocale("runtime:rt-idem", "zh-CN", {
      runtimeIdemPack: { a: "1", b: { c: "2" } }
    });
    expect(spy).toHaveBeenCalledTimes(1);

    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-idem", "zh-CN", {
        runtimeIdemPack: { b: { c: "2" }, a: "1" }
      })
    ).not.toThrow();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("同 dir + 同语言内容不同抛冲突错（含 dir 与差异键）", () => {
    registerRuntimeExtensionLocale("runtime:rt-diff", "zh-CN", {
      runtimeDiffPack: { title: "原内容" }
    });
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-diff", "zh-CN", {
        runtimeDiffPack: { title: "新内容" }
      })
    ).toThrow(/runtimeDiffPack.*runtime:rt-diff.*zh-CN/);
    // 语言别名归一后同样视为重复注册
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-diff", "zh", {
        runtimeDiffPack: { title: "新内容" }
      })
    ).toThrow(/runtimeDiffPack.*runtime:rt-diff/);
  });

  it("不支持的语言抛明确错误", () => {
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-lang", "fr", {
        runtimeFrPack: { title: "bonjour" }
      })
    ).toThrow(/语言不受支持.*fr.*runtime:rt-lang/);
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-lang", "en-US", {
        runtimeEnUsPack: { title: "hi" }
      })
    ).toThrow(/语言不受支持.*en-US/);
  });
});

describe("registerRuntimeExtensionLocale 冲突 fail-fast", () => {
  it("与宿主命名空间冲突时抛错并含键名、dir 与来源", () => {
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-host", "zh-CN", {
        commonLabels: { title: "冲突" }
      })
    ).toThrow(/commonLabels.*runtime:rt-host.*宿主 locales\/zh-CN\.yaml/);

    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-host", "en", {
        commonLabels: { title: "conflict" }
      })
    ).toThrow(/commonLabels.*runtime:rt-host.*宿主 locales\/en\.yaml/);
  });

  it("与静态扩展命名空间冲突时抛错", () => {
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-ext", "zh-CN", {
        pluginNote: { title: "冲突" }
      })
    ).toThrow(/pluginNote.*runtime:rt-ext.*扩展目录/);
  });

  it("与静态模块独占命名空间冲突时抛错", async () => {
    await ensureAllModuleLocales();
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-module", "zh-CN", {
        codegen: { title: "冲突" }
      })
    ).toThrow(/codegen.*runtime:rt-module.*模块 devtools/);
  });

  it("与其它 runtime 扩展命名空间冲突时抛错并指出已有归属", () => {
    registerRuntimeExtensionLocale("runtime:rt-first", "zh-CN", {
      runtimeSharedPack: { title: "先注册" }
    });
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-second", "zh-CN", {
        runtimeSharedPack: { title: "后注册" }
      })
    ).toThrow(/runtimeSharedPack.*runtime:rt-second.*runtime:rt-first/);
  });

  it("发生冲突时不留下半注册状态", () => {
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-atomic", "zh-CN", {
        runtimeAtomicPack: { title: "不应生效" },
        commonLabels: { title: "冲突" }
      })
    ).toThrow(/commonLabels.*runtime:rt-atomic/);

    expect(transformI18n("runtimeAtomicPack.title")).toBe(
      "runtimeAtomicPack.title"
    );
    // 冲突未占用命名空间，其它 dir 可正常注册同名键
    expect(() =>
      registerRuntimeExtensionLocale("runtime:rt-atomic-other", "zh-CN", {
        runtimeAtomicPack: { title: "可注册" }
      })
    ).not.toThrow();
    expect(transformI18n("runtimeAtomicPack.title")).toBe("可注册");
  });
});

describe("runtime 扩展词条注销与替换", () => {
  it("注销后扩展词条恢复为 key 并响应式更新，zh / en 同步清理", async () => {
    await ensureLocale("en");
    setLocale("zh");
    registerRuntimeExtensionLocale("runtime:rt-unreg", "zh-CN", {
      runtimeUnregPack: { title: "中文文案" }
    });
    registerRuntimeExtensionLocale("runtime:rt-unreg", "en", {
      runtimeUnregPack: { title: "English copy" }
    });
    const label = computed(() => transformI18n("runtimeUnregPack.title"));
    expect(label.value).toBe("中文文案");
    setLocale("en");
    expect(transformI18n("runtimeUnregPack.title")).toBe("English copy");

    unregisterRuntimeExtensionLocales("rt-unreg");
    expect(transformI18n("runtimeUnregPack.title")).toBe(
      "runtimeUnregPack.title"
    );
    setLocale("zh");
    expect(label.value).toBe("runtimeUnregPack.title");
  });

  it("注销不删除宿主既有同名 key，冲突替换被拒绝且不留下变更", () => {
    setLocale("zh");
    const hostValue = transformI18n("commonLabels.description");
    expect(hostValue).toBe("备注");
    expect(() =>
      replaceRuntimeExtensionLocales("rt-host", [
        {
          lang: "zh-CN",
          messages: { commonLabels: { description: "覆盖宿主" } }
        }
      ])
    ).toThrow(/commonLabels/);
    unregisterRuntimeExtensionLocales("rt-host");
    expect(transformI18n("commonLabels.description")).toBe(hostValue);
  });

  it("两个扩展不同 namespace 互不影响", () => {
    setLocale("zh");
    registerRuntimeExtensionLocale("runtime:rt-keep-a", "zh-CN", {
      runtimeKeepA: { title: "A 文案" }
    });
    registerRuntimeExtensionLocale("runtime:rt-keep-b", "zh-CN", {
      runtimeKeepB: { title: "B 文案" }
    });
    unregisterRuntimeExtensionLocales("rt-keep-a");
    expect(transformI18n("runtimeKeepA.title")).toBe("runtimeKeepA.title");
    expect(transformI18n("runtimeKeepB.title")).toBe("B 文案");
    unregisterRuntimeExtensionLocales("rt-keep-b");
    expect(transformI18n("runtimeKeepB.title")).toBe("runtimeKeepB.title");
  });

  it("替换词条时移除旧键并刷新响应式结果", () => {
    setLocale("zh");
    const label = computed(() => transformI18n("runtimeHotPack.title"));
    registerRuntimeExtensionLocale("runtime:rt-hot", "zh-CN", {
      runtimeHotPack: { title: "旧标题", oldOnly: "旧键" }
    });
    expect(label.value).toBe("旧标题");

    replaceRuntimeExtensionLocales("rt-hot", [
      {
        lang: "zh",
        messages: { runtimeHotPack: { title: "新标题", newOnly: "新键" } }
      }
    ]);
    expect(label.value).toBe("新标题");
    expect(transformI18n("runtimeHotPack.newOnly")).toBe("新键");
    expect(transformI18n("runtimeHotPack.oldOnly")).toBe(
      "runtimeHotPack.oldOnly"
    );

    unregisterRuntimeExtensionLocales("rt-hot");
    expect(label.value).toBe("runtimeHotPack.title");
  });

  it("替换校验失败时保留旧词条", () => {
    setLocale("zh");
    registerRuntimeExtensionLocale("runtime:rt-hot-fail", "zh-CN", {
      runtimeHotFailPack: { title: "保留旧值" }
    });
    expect(() =>
      replaceRuntimeExtensionLocales("rt-hot-fail", [
        {
          lang: "zh-CN",
          messages: {
            runtimeHotFailPack: { title: "新值" },
            commonLabels: { description: "冲突" }
          }
        }
      ])
    ).toThrow(/commonLabels/);
    expect(transformI18n("runtimeHotFailPack.title")).toBe("保留旧值");
    unregisterRuntimeExtensionLocales("rt-hot-fail");
  });
});

describe("registerRuntimeExtensionLocale en 懒加载合并", () => {
  it("en 尚未加载时注册的词条在 ensureLocale('en') 合并时并入", async () => {
    vi.resetModules();
    const fresh = await import("@/plugins/i18n");
    fresh.registerRuntimeExtensionLocale("runtime:rt-lazy-en", "zh-CN", {
      runtimeLazyPack: { title: "懒加载中文" }
    });
    fresh.registerRuntimeExtensionLocale("runtime:rt-lazy-en", "en", {
      runtimeLazyPack: { title: "Lazy English" }
    });
    expect(fresh.transformI18n("runtimeLazyPack.title")).toBe("懒加载中文");

    await fresh.ensureLocale("en");
    const locale = fresh.i18n.global.locale;
    if (typeof locale === "string") {
      fresh.i18n.global.locale = "en";
    } else {
      locale.value = "en";
    }
    expect(fresh.transformI18n("runtimeLazyPack.title")).toBe("Lazy English");
  });
});
