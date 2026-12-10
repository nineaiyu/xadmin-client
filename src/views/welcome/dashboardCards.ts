import { getKeyList } from "@pureadmin/utils";
import type { useI18n } from "vue-i18n";
import type { ChartCardItem, UserActiveCardItem } from "./dashboardState";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 首页卡片的回填口径（纯函数）：统计卡的数值 / 环比 / 折线，以及活跃用户卡的文案。
 * 取数与失败处理见 dashboardFetchers。
 */

/** 环比百分比文案：上涨带 + 号（如 +12%），持平与下降原样（0% / -5%） */
export function formatPercent(percent: number): string {
  return percent > 0 ? `+${percent}%` : `${percent}%`;
}

/** 趋势窗口内按天的计数序列 */
export function trendCounts(
  results: Array<{ count?: number }> | undefined
): number[] {
  return getKeyList(results ?? [], "count", false);
}

/**
 * 用户人数趋势：按「累计总量」口径回填 —— 窗口前存量（总量 − 窗口内注册数）加上逐日
 * 注册的前缀和，末点恒等于卡片数值。仅按日增量时，无注册的日子会把折线压在零轴上看不见。
 */
export function cumulativeTrend(counts: number[], total: number): number[] {
  const registered = counts.reduce((sum, count) => sum + count, 0);
  let accum = Math.max(0, total - registered);
  return counts.map(count => (accum += count));
}

/** 统计卡的回填内容 */
export interface TrendCardPatch {
  value: number;
  percent: number;
  data: number[];
}

/** 统计卡回填：保留占位卡的名称 / 图标 / 色调，只换数值、环比与折线数据 */
export function fillTrendCard(
  card: ChartCardItem,
  patch: TrendCardPatch
): ChartCardItem {
  return {
    ...card,
    value: patch.value,
    percent: formatPercent(patch.percent),
    data: patch.data
  };
}

/** 活跃用户卡：行结构为 [天数, 注册数, 活跃数]，1 天档显示「今日」，其余为「N天」 */
export function toActiveCard(item: number[], t: TFunction): UserActiveCardItem {
  return {
    name: item[0] === 1 ? t("welcome.today") : `${item[0]}${t("welcome.days")}`,
    value: item,
    duration: 2200
  };
}
