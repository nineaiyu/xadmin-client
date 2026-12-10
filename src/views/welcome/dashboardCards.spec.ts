import { describe, expect, it } from "vitest";

import {
  cumulativeTrend,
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

  it("用户人数累计趋势：窗口前存量 + 逐日注册前缀和，末点等于总量", () => {
    // 窗口内无注册：平在总量上的一条线
    expect(cumulativeTrend([0, 0, 0], 134)).toEqual([134, 134, 134]);
    expect(cumulativeTrend([1, 0, 2], 10)).toEqual([8, 8, 10]);
    // 无趋势窗口：空序列（图表走占位环）
    expect(cumulativeTrend([], 10)).toEqual([]);
    // 增量之和大于总量（数据不一致）时存量兜底 0
    expect(cumulativeTrend([1, 2], 2)).toEqual([1, 3]);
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
