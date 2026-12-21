import { describe, expect, it } from "vitest";
import type {
  AggregateResult,
  DashboardCard
} from "@/extensions/dataset/api/dataset/datasets";
import {
  chartCardOption,
  chartCardPalette,
  chartCardScheme,
  chartCardSnapshotValue
} from "../chartCardOptions";

/**
 * 卡片配色 / 选项 / 快照文本（自 ChartCard 抽出的纯函数）：
 * 色板顺序、强制深 / 浅基线优先级、系列形态与快照文本兜底。
 */

/** 浅色主题下 EP 变量在 jsdom 缺失时的回退色（与 chartTheme 同值） */
const PRIMARY = "#006be6";
const ACCENT = "#9a66e4";

const BAR_CARD: DashboardCard = {
  id: "c1",
  dataset: "ds-1",
  title: "分布",
  chart_type: "bar",
  group_by: "gender",
  metric: "count"
};

const LINE_CARD: DashboardCard = { ...BAR_CARD, id: "c2", chart_type: "line" };

const PIE_CARD: DashboardCard = { ...BAR_CARD, id: "c3", chart_type: "pie" };

const RESULT: AggregateResult = {
  name: "x",
  metric: "count",
  series: [
    { name: "男", value: 3, raw: 1 },
    { name: "女", value: 5, raw: 0 }
  ]
};

/** 选项面按键取值（ECharts 选项是宽联合类型，断言时按记录收窄） */
const optionOf = (
  card: DashboardCard,
  theme: { dark: boolean; forceDark?: boolean; forceLight?: boolean }
) =>
  chartCardOption({ card, result: RESULT, theme }) as Record<string, unknown>;

const firstSeriesOf = (option: Record<string, unknown>) =>
  (option.series as Record<string, unknown>[])[0];

describe("chartCardPalette", () => {
  it("六个色位：EP 语义色依次取色，末位为图表强调色", () => {
    const palette = chartCardPalette();
    expect(palette).toHaveLength(6);
    expect(palette[0]).toBe(PRIMARY);
    expect(palette[5]).toBe(ACCENT);
  });
});

describe("chartCardScheme", () => {
  it("跟随站点：亮色取 EP 变量（jsdom 回退值）", () => {
    const scheme = chartCardScheme({ dark: false });
    expect(scheme.tooltipBg).toBe("#ffffff");
    expect(scheme.text).toBe("#303133");
    expect(scheme.exportBg).toBe("#ffffff");
  });

  it("深色：固定深色基线（不读站点变量）", () => {
    const scheme = chartCardScheme({ dark: true });
    expect(scheme.tooltipBg).toBe("#1d1e1f");
    expect(scheme.axisLine).toBe("#4c4d4f");
    expect(scheme.pieBorder).toBe("transparent");
  });

  it("forceLight：站点暗色也走固定浅色基线", () => {
    const scheme = chartCardScheme({ dark: true, forceLight: true });
    expect(scheme.tooltipBg).toBe("#ffffff");
    expect(scheme.text).toBe("#303133");
    expect(scheme.splitLine).toBe("#ebeef5");
  });

  it("forceDark 优先于 forceLight", () => {
    // dark 由调用方先行合并（forceDark 参与判定），两者同传时按深色基线
    const scheme = chartCardScheme({
      dark: true,
      forceDark: true,
      forceLight: true
    });
    expect(scheme.tooltipBg).toBe("#1d1e1f");
  });
});

describe("chartCardOption", () => {
  it("柱状：category 轴 + 主色系列", () => {
    const option = optionOf(BAR_CARD, { dark: false });
    expect((option.tooltip as Record<string, unknown>).trigger).toBe("axis");
    expect(firstSeriesOf(option)).toMatchObject({
      name: "分布",
      type: "bar",
      data: [3, 5],
      itemStyle: { color: PRIMARY }
    });
  });

  it("折线：平滑 + 面积渐变", () => {
    const series = firstSeriesOf(optionOf(LINE_CARD, { dark: false }));
    expect(series.type).toBe("line");
    expect(series.smooth).toBe(true);
    expect(series.areaStyle).toBeTruthy();
  });

  it("饼图：分类色板循环取色，深色配色随主题", () => {
    const option = optionOf(PIE_CARD, { dark: true });
    expect((option.tooltip as Record<string, unknown>).trigger).toBe("item");
    const series = firstSeriesOf(option);
    expect(series.type).toBe("pie");
    const data = series.data as { itemStyle: { color: string } }[];
    expect(data.map(item => item.itemStyle.color)).toEqual([
      PRIMARY,
      chartCardPalette()[1]
    ]);
    expect((option.legend as Record<string, unknown>).textStyle).toEqual({
      color: "#cfd3dc"
    });
  });
});

describe("chartCardSnapshotValue", () => {
  it("正常态取当前展示值", () => {
    expect(chartCardSnapshotValue("", 42)).toBe("42");
    expect(chartCardSnapshotValue("", 0)).toBe("0");
  });

  it("失败态优先展示错误文案（数字卡无位图，快照不能是旧值）", () => {
    expect(chartCardSnapshotValue("无权限", 42)).toBe("无权限");
  });
});
