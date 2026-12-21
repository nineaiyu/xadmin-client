import type { UtilsEChartsOption } from "@pureadmin/utils";
import type {
  AggregateResult,
  DashboardCard
} from "@/extensions/dataset/api/dataset/datasets";
import { withAlpha, type ChartColorScheme } from "@/utils/chartTheme";

/** 提示词/坐标轴共用的取色形态（与 chartColorScheme 一一对应） */
type TooltipStyle = {
  backgroundColor: string;
  borderColor: string;
  textStyle: { color: string };
  axisPointer: { lineStyle: { color: string } };
};

type OptionContext = {
  card: DashboardCard;
  result: AggregateResult;
  scheme: ChartColorScheme;
};

/** 饼图选项：图例 + 扇区留白/圆角 + 分类色板循环 */
function buildPieOption({
  card,
  result,
  colors,
  scheme,
  tooltipStyle
}: OptionContext & {
  colors: string[];
  tooltipStyle: TooltipStyle;
}): UtilsEChartsOption {
  return {
    aria: { enabled: true },
    tooltip: { trigger: "item", ...tooltipStyle },
    legend: {
      bottom: 0,
      icon: "circle",
      textStyle: { color: scheme.textSecondary }
    },
    series: [
      {
        name: card.title,
        type: "pie",
        radius: ["38%", "62%"],
        // 扇区间留白 + 圆角：默认相邻扇区紧贴，深底上层次感不足
        itemStyle: {
          borderColor: scheme.pieBorder,
          borderWidth: 2,
          borderRadius: 4
        },
        // 标签与引导线显式取配色方案：默认文本色在深色底上不可读
        label: { color: scheme.textSecondary },
        labelLine: { lineStyle: { color: scheme.axisLine } },
        data: result.series.map((item, index) => ({
          name: item.name || "-",
          value: Number(item.value ?? 0),
          itemStyle: { color: colors[index % colors.length] }
        }))
      }
    ]
  };
}

/** 柱状 / 折线选项：共用 category 轴，折线补面积渐变 */
function buildCartesianOption({
  card,
  result,
  primary,
  scheme,
  tooltipStyle
}: OptionContext & {
  primary: string;
  tooltipStyle: TooltipStyle;
}): UtilsEChartsOption {
  const names = result.series.map(item => item.name);
  const values = result.series.map(item => Number(item.value ?? 0));
  const axisLabelStyle = { color: scheme.textSecondary };
  const axisLineStyle = { lineStyle: { color: scheme.axisLine } };
  const isLine = card.chart_type === "line";
  return {
    aria: { enabled: true },
    tooltip: { trigger: "axis", ...tooltipStyle },
    grid: { top: "24px", left: "48px", right: "24px", bottom: "36px" },
    xAxis: {
      type: "category",
      boundaryGap: !isLine,
      data: names,
      axisLabel: axisLabelStyle,
      axisLine: axisLineStyle,
      axisTick: axisLineStyle
    },
    yAxis: {
      type: "value",
      axisLabel: axisLabelStyle,
      splitLine: { lineStyle: { color: scheme.splitLine } }
    },
    series: [
      {
        name: card.title,
        type: isLine ? "line" : "bar",
        smooth: isLine,
        showSymbol: isLine,
        barMaxWidth: 36,
        data: values,
        itemStyle: {
          color: primary,
          // 柱状圆角（折线不适用，走线宽与面积表达）
          ...(isLine ? {} : { borderRadius: [6, 6, 0, 0] })
        },
        lineStyle: { width: 2, color: primary },
        // 折线配面积渐变（主色 24% → 透明），大屏与看板上更有层次
        ...(isLine
          ? {
              areaStyle: {
                color: {
                  type: "linear",
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 1,
                  colorStops: [
                    { offset: 0, color: withAlpha(primary, 0.24) },
                    { offset: 1, color: withAlpha(primary, 0) }
                  ]
                }
              }
            }
          : {})
      }
    ]
  };
}

/**
 * 卡片图表选项（自 ChartCard.buildSeriesOptions 抽出，行为不变）：
 * 饼图与柱/折线共用提示词与配色，系列名统一取卡片标题。
 */
export function buildChartSeriesOption({
  card,
  result,
  colors,
  primary,
  scheme
}: OptionContext & {
  /** 分类色板（饼图扇区循环取色） */
  colors: string[];
  /** 柱/折线主色 */
  primary: string;
}): UtilsEChartsOption {
  // tooltip / 坐标轴 / 图例统一取配色方案：亮色跟随 EP 变量，暗色与恒深色大屏
  // 用固定深色基线（站点亮色时 EP 变量仍是亮色，不能用于深色画布）
  const tooltipStyle: TooltipStyle = {
    backgroundColor: scheme.tooltipBg,
    borderColor: scheme.tooltipBorder,
    textStyle: { color: scheme.text },
    axisPointer: { lineStyle: { color: scheme.textSecondary } }
  };
  return card.chart_type === "pie"
    ? buildPieOption({ card, result, colors, scheme, tooltipStyle })
    : buildCartesianOption({ card, result, primary, scheme, tooltipStyle });
}
