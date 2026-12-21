import type { UtilsEChartsOption } from "@pureadmin/utils";
import type {
  AggregateResult,
  DashboardCard
} from "@/extensions/dataset/api/dataset/datasets";
import {
  CHART_ACCENT,
  chartColorScheme,
  chartLightColorScheme,
  epColor,
  type ChartColorScheme
} from "@/utils/chartTheme";
import { buildChartSeriesOption } from "../components/chartSeriesOptions";

/** 取色作用域：卡片自身（大屏根节点内联覆写的主色对后代可见） */
type ColorScope = HTMLElement | null | undefined;

/** 卡片主题标记：站点明暗 + 页面级强制深 / 浅（大屏、投屏） */
export type CardThemeFlags = {
  /** 站点（或父级注入）的深色判定结果 */
  dark: boolean;
  /** 强制深色：不跟随站点主题 */
  forceDark?: boolean;
  /** 强制浅色：站点暗色时也按固定浅色基线渲染 */
  forceLight?: boolean;
};

/**
 * 分类色板：EP 语义色跟随主题（第 6 色为图表专用强调色，集中定义于 chartTheme）；
 * 调用时读取（主题切换 / 作用域变化后即时生效）。
 */
export function chartCardPalette(scope?: ColorScope): string[] {
  return [
    epColor("primary", scope),
    epColor("success", scope),
    epColor("warning", scope),
    epColor("danger", scope),
    epColor("info", scope),
    CHART_ACCENT
  ];
}

/** 配色方案：强制浅色走固定浅色基线（站点暗色时也不被污染） */
export function chartCardScheme(
  { dark, forceDark, forceLight }: CardThemeFlags,
  scope?: ColorScope
): ChartColorScheme {
  return forceLight && !forceDark
    ? chartLightColorScheme()
    : chartColorScheme(dark, scope);
}

/** 卡片图表选项：色板 / 主色 / 配色方案一次取齐后交给系列构建 */
export function chartCardOption({
  card,
  result,
  theme,
  scope
}: {
  card: DashboardCard;
  result: AggregateResult;
  theme: CardThemeFlags;
  scope?: ColorScope;
}): UtilsEChartsOption {
  return buildChartSeriesOption({
    card,
    result,
    colors: chartCardPalette(scope),
    primary: epColor("primary", scope),
    scheme: chartCardScheme(theme, scope)
  });
}

/** 快照文本：数字 / 指标卡没有图表位图，取当前展示值（失败态展示错误文案）供长图绘制 */
export function chartCardSnapshotValue(
  errorMsg: string,
  total: number
): string {
  return errorMsg ? errorMsg : String(total);
}
