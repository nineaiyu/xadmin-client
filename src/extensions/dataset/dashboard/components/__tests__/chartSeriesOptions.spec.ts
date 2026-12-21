import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ChartCard from "../ChartCard.vue";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";

/**
 * ChartCard 图表 series/选项构造特征测试（纯函数抽出前先经组件行为钉住）：
 * - 选项键顺序、坐标轴/网格/提示词形状；
 * - bar / line 系列属性与折线面积渐变；
 * - pie 图例、扇区配色循环与空名回退。
 */

const state = vi.hoisted(() => ({
  aggregateMock: vi.fn(),
  executeMock: vi.fn(),
  setOptionsMock: vi.fn(),
  initTheme: undefined as string | undefined
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  datasetApi: {
    execute: state.executeMock,
    aggregate: state.aggregateMock
  }
}));
vi.mock("@pureadmin/utils", () => ({
  useDark: () => ({ isDark: { value: false } }),
  useResizeObserver: () => undefined,
  useECharts: (_el: unknown, options?: { theme?: { value?: string } }) => {
    state.initTheme = options?.theme?.value;
    return {
      setOptions: state.setOptionsMock,
      resize: vi.fn(),
      getInstance: () => null
    };
  }
}));
vi.mock("@/utils/chart", () => ({
  waitChartSized: vi.fn().mockResolvedValue(true)
}));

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

/** 浅色主题下 EP 变量在 jsdom 缺失时的回退色（与 chartTheme 同值） */
const PRIMARY = "#006be6";
const SUCCESS = "#57d188";

const seriesOf = (...items: { name: string; value: number }[]) => ({
  name: "x",
  metric: "count",
  series: items
});

async function renderCard(
  card: DashboardCard,
  result = seriesOf({ name: "男", value: 3 }, { name: "女", value: 5 })
) {
  state.aggregateMock.mockResolvedValue({ code: 1000, data: result });
  mount(ChartCard, {
    props: { card },
    global: { stubs: { "el-button": true, ReSkeleton: true } }
  });
  await flushPromises();
  expect(state.setOptionsMock).toHaveBeenCalled();
  return state.setOptionsMock.mock.calls[0][0] as Record<string, unknown>;
}

beforeEach(() => {
  state.aggregateMock.mockReset();
  state.executeMock.mockReset();
  state.setOptionsMock.mockReset();
  state.initTheme = undefined;
});

describe("bar 选项", () => {
  it("顶层键顺序与 axis/grid 固定", async () => {
    const option = await renderCard(BAR_CARD);
    expect(Object.keys(option)).toEqual([
      "aria",
      "tooltip",
      "grid",
      "xAxis",
      "yAxis",
      "series"
    ]);
    expect(option.aria).toEqual({ enabled: true });
    expect(option.tooltip).toMatchObject({
      trigger: "axis",
      backgroundColor: "#ffffff",
      borderColor: "#ebeef5",
      textStyle: { color: "#303133" },
      axisPointer: { lineStyle: { color: "#606266" } }
    });
    expect(option.grid).toEqual({
      top: "24px",
      left: "48px",
      right: "24px",
      bottom: "36px"
    });
    expect(option.xAxis).toEqual({
      type: "category",
      boundaryGap: true,
      data: ["男", "女"],
      axisLabel: { color: "#606266" },
      axisLine: { lineStyle: { color: "#dcdfe6" } },
      axisTick: { lineStyle: { color: "#dcdfe6" } }
    });
    expect(option.yAxis).toEqual({
      type: "value",
      axisLabel: { color: "#606266" },
      splitLine: { lineStyle: { color: "#ebeef5" } }
    });
  });

  it("系列属性：柱状圆角、主色、数值顺序", async () => {
    const option = await renderCard(BAR_CARD);
    const series = (option.series as Record<string, unknown>[])[0];
    expect(Object.keys(series)).toEqual([
      "name",
      "type",
      "smooth",
      "showSymbol",
      "barMaxWidth",
      "data",
      "itemStyle",
      "lineStyle"
    ]);
    expect(series).toMatchObject({
      name: "分布",
      type: "bar",
      smooth: false,
      showSymbol: false,
      barMaxWidth: 36,
      data: [3, 5],
      itemStyle: { color: PRIMARY, borderRadius: [6, 6, 0, 0] },
      lineStyle: { width: 2, color: PRIMARY }
    });
    expect(series.areaStyle).toBeUndefined();
  });
});

describe("line 选项", () => {
  it("折线：boundaryGap 关闭、平滑、面积渐变端点", async () => {
    const option = await renderCard(LINE_CARD);
    expect((option.xAxis as { boundaryGap: boolean }).boundaryGap).toBe(false);
    const series = (option.series as Record<string, unknown>[])[0];
    expect(series).toMatchObject({
      type: "line",
      smooth: true,
      showSymbol: true,
      data: [3, 5],
      itemStyle: { color: PRIMARY }
    });
    expect((series.itemStyle as { borderRadius?: unknown }).borderRadius).toBe(
      undefined
    );
    expect(series.areaStyle).toEqual({
      color: {
        type: "linear",
        x: 0,
        y: 0,
        x2: 0,
        y2: 1,
        colorStops: [
          { offset: 0, color: "rgba(0, 107, 230, 0.24)" },
          { offset: 1, color: "rgba(0, 107, 230, 0)" }
        ]
      }
    });
  });
});

describe("pie 选项", () => {
  it("提示/图例/扇区结构与配色循环", async () => {
    const option = await renderCard(
      PIE_CARD,
      seriesOf(
        { name: "男", value: 3 },
        { name: "", value: 5 },
        { name: "未知", value: 1 }
      )
    );
    expect(Object.keys(option)).toEqual([
      "aria",
      "tooltip",
      "legend",
      "series"
    ]);
    expect(option.tooltip).toMatchObject({ trigger: "item" });
    expect(option.legend).toEqual({
      bottom: 0,
      icon: "circle",
      textStyle: { color: "#606266" }
    });

    const series = (option.series as Record<string, unknown>[])[0];
    expect(Object.keys(series)).toEqual([
      "name",
      "type",
      "radius",
      "itemStyle",
      "label",
      "labelLine",
      "data"
    ]);
    expect(series).toMatchObject({
      name: "分布",
      type: "pie",
      radius: ["38%", "62%"],
      itemStyle: {
        borderColor: "#ffffff",
        borderWidth: 2,
        borderRadius: 4
      },
      label: { color: "#606266" },
      labelLine: { lineStyle: { color: "#dcdfe6" } }
    });
    expect(series.data).toEqual([
      { name: "男", value: 3, itemStyle: { color: PRIMARY } },
      { name: "-", value: 5, itemStyle: { color: SUCCESS } },
      {
        name: "未知",
        value: 1,
        itemStyle: { color: "#efbd48" }
      }
    ]);
  });
});
