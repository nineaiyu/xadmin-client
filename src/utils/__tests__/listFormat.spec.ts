import { describe, expect, it, vi } from "vitest";

import { formatList } from "../listFormat";

describe("formatList", () => {
  it("按语言选择枚举分隔符：中文顿号、英文逗号", () => {
    expect(formatList(["alice", "bob", "carol"], "zh")).toBe(
      "alice、bob、carol"
    );
    expect(formatList(["alice", "bob", "carol"], "en")).toBe(
      "alice, bob, carol"
    );
  });

  it("单项不加分隔符，数字按文本拼接", () => {
    expect(formatList(["alice"], "en")).toBe("alice");
    expect(formatList([1, 2], "zh")).toBe("1、2");
  });

  it("空列表返回空串（调用方按既有语义补占位）", () => {
    expect(formatList([], "zh")).toBe("");
    expect(formatList(["", null as never], "zh")).toBe("");
  });

  it("非 BCP47 语言标记与空 locale 回流落分隔符", () => {
    // zh_CN 不是 BCP47 标记：按缺省逗号处理，不能依赖各引擎 ICU 的容错口径
    expect(formatList(["a", "b"], "zh_CN")).toBe("a, b");
    expect(formatList(["a", "b"], "")).toBe("a, b");
    expect(formatList(["a", "b"], undefined, " | ")).toBe("a | b");
  });

  it("不依赖 Intl.ListFormat：引擎 ICU 差异不得改变中文分隔符", () => {
    // V8 的窄式枚举输出「、」，JavaScriptCore 输出「和」——曾让 webkit E2E 稳定失败
    const spy = vi
      .spyOn(Intl, "ListFormat")
      .mockImplementation((() => ({ format: () => "alice和bob" })) as never);
    try {
      expect(formatList(["alice", "bob"], "zh-CN")).toBe("alice、bob");
    } finally {
      spy.mockRestore();
    }
  });
});
