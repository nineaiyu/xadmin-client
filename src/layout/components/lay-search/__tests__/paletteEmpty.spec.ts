import { describe, expect, it } from "vitest";
import { shouldShowPaletteEmpty } from "../paletteEmpty";

/** 无关键词、无历史、无快捷动作时的基准输入 */
const base = {
  keyword: "",
  historyCount: 0,
  commandCount: 0,
  resultCount: 0,
  globalGroupCount: 0,
  globalLoading: false,
  hasAskAiEntry: false
};

describe("命令面板空态判定", () => {
  it("无关键词且无历史 / 快捷动作才判空", () => {
    expect(shouldShowPaletteEmpty(base)).toBe(true);
    expect(shouldShowPaletteEmpty({ ...base, historyCount: 1 })).toBe(false);
    expect(shouldShowPaletteEmpty({ ...base, commandCount: 1 })).toBe(false);
  });

  it("全局检索在途不判空（避免先闪「暂无数据」）", () => {
    expect(
      shouldShowPaletteEmpty({ ...base, keyword: "订单", globalLoading: true })
    ).toBe(false);
  });

  it("检索结束且零命中判空", () => {
    expect(
      shouldShowPaletteEmpty({ ...base, keyword: "订单", globalLoading: false })
    ).toBe(true);
  });

  it("有菜单命中 / 全局分组 / 问 AI 出口时均不判空", () => {
    expect(
      shouldShowPaletteEmpty({ ...base, keyword: "用户", resultCount: 2 })
    ).toBe(false);
    expect(
      shouldShowPaletteEmpty({ ...base, keyword: "订单", globalGroupCount: 1 })
    ).toBe(false);
    expect(
      shouldShowPaletteEmpty({ ...base, keyword: "订单", hasAskAiEntry: true })
    ).toBe(false);
  });
});
