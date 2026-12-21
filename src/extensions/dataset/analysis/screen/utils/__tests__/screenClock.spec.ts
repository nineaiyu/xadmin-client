import { afterEach, describe, expect, it, vi } from "vitest";

import { formatScreenClock } from "../screenClock";

describe("formatScreenClock", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("按传入 locale 输出 24 小时制时间", () => {
    vi.spyOn(Date.prototype, "toLocaleTimeString").mockReturnValue("13:05:00");
    expect(formatScreenClock("en")).toBe("13:05:00");
  });

  it("非 BCP47 语言标记（如 zh_CN）不抛错，回落浏览器默认 locale", () => {
    // Intl 对下划线写法抛 RangeError：时钟不能因此整块面板报错
    expect(() => formatScreenClock("zh_CN")).not.toThrow();
    expect(formatScreenClock("zh_CN")).not.toBe("");
  });
});
