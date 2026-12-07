import { describe, expect, it } from "vitest";

import {
  fillTrendCard,
  formatPercent,
  toActiveCard,
  trendCounts
} from "./dashboardCards";
import type { ChartCardItem } from "./dashboardState";

/** 首页卡片回填口径（纯函数）；经取数器的整体行为见 dashboardFetchersCards.spec.ts */

const t = (key: string) => key;

describe("首页卡片回填口径", () => {
  it("环比文案：上涨带 + 号，持平与下降原样", () => {
    expect(formatPercent(12.5)).toBe("+12.5%");
    expect(formatPercent(0)).toBe("0%");
    expect(formatPercent(-5)).toBe("-5%");
  });

  it("趋势序列取每天计数；缺趋势时为空数组", () => {
    expect(trendCounts([{ count: 3 }, { count: 5 }])).toEqual([3, 5]);
    expect(trendCounts([])).toEqual([]);
    expect(trendCounts(undefined)).toEqual([]);
  });

  it("统计卡回填只换数值 / 环比 / 折线，名称、图标、色调与动画时长沿用占位卡", () => {
    const placeholder: ChartCardItem = {
      icon: {} as ChartCardItem["icon"],
      tone: "warning",
      duration: 2200,
      name: "请求数",
      value: 0,
      percent: "",
      data: []
    };

    const filled = fillTrendCard(placeholder, {
      value: 8,
      percent: 12,
      data: [3, 5, 8]
    });

    expect(filled).toEqual({
      icon: placeholder.icon,
      tone: "warning",
      duration: 2200,
      name: "请求数",
      value: 8,
      percent: "+12%",
      data: [3, 5, 8]
    });
    // 占位卡不被改动
    expect(placeholder.value).toBe(0);
  });

  it("活跃用户卡：1 天档显示「今日」，其余为「N天」；行数据原样带入", () => {
    expect(toActiveCard([1, 2, 3], t)).toEqual({
      name: "welcome.today",
      value: [1, 2, 3],
      duration: 2200
    });
    expect(toActiveCard([7, 6, 7], t).name).toBe("7welcome.days");
  });
});
