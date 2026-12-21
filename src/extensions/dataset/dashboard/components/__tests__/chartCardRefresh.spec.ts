import { flushPromises, mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

import ChartCard from "../ChartCard.vue";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";

/**
 * 仪表盘卡片的刷新与兜底口径（自 chartCard.spec 拆出，行数门禁）：
 *
 * 1. 自动刷新（10s/30s/60s 档与展板轮询）走 refreshToken 入口，静默标记必须穿透到
 *    令牌——否则每个刷新周期都会把整卡闪一次骨架（与实时推送帧的观感不一致）；
 * 2. 容器 30 帧内拿不到非 0 尺寸时不能静默留白，要落到可读兜底态 + 重试入口；
 * 3. 指标卡配置了 group_by / date_trunc（仪表盘卡片或大屏指标卡窗格）时原样透传。
 */

const state = vi.hoisted(() => ({
  executeMock: vi.fn(),
  aggregateMock: vi.fn(),
  setOptionsMock: vi.fn(),
  resizeMock: vi.fn(),
  /** 图表重算前的尺寸等待结果（缺省 true；超时分支用例单独改） */
  sized: true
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
  useECharts: () => ({
    setOptions: state.setOptionsMock,
    resize: state.resizeMock,
    getInstance: () => null
  })
}));
// jsdom 容器没有布局尺寸：尺寸等待结果由用例指定
vi.mock("@/utils/chart", () => ({
  waitChartSized: vi.fn(() => Promise.resolve(state.sized))
}));

const NUMBER_CARD: DashboardCard = {
  id: "c1",
  dataset: "ds-1",
  title: "总数",
  chart_type: "number"
};

const METRIC_COUNT_CARD: DashboardCard = {
  id: "c2",
  dataset: "ds-1",
  title: "计数",
  chart_type: "metric",
  metric: "count"
};

const BAR_CARD: DashboardCard = {
  id: "c3",
  dataset: "ds-1",
  title: "分布",
  chart_type: "bar",
  group_by: "gender",
  metric: "count"
};

const mountCard = (
  card: DashboardCard,
  extraProps: Record<string, unknown> = {}
) =>
  mount(ChartCard, {
    props: { card, ...extraProps },
    global: { stubs: { "el-button": true, ReSkeleton: true } }
  });

const skeletonVisible = (wrapper: ReturnType<typeof mountCard>) =>
  wrapper.find('[data-testid="chart-card-skeleton"]').exists();

/** 手工可控的挂起请求：用于观察加载中途的骨架状态 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

const TOTAL_FRAME = {
  code: 1000,
  data: { columns: [], rows: [], total: 7, limit: 1000 }
};

beforeEach(() => {
  state.executeMock.mockReset().mockResolvedValue(TOTAL_FRAME);
  state.aggregateMock.mockReset().mockResolvedValue({
    code: 1000,
    data: {
      name: "x",
      metric: "count",
      series: [{ name: "A", value: 3, raw: 1 }]
    }
  });
  state.setOptionsMock.mockReset();
  state.resizeMock.mockReset();
  state.sized = true;
});

describe("ChartCard 静默刷新（自动刷新 / 轮询）", () => {
  it("静默令牌刷新：不闪骨架，结果照常更新", async () => {
    const wrapper = mountCard(NUMBER_CARD, {
      refreshToken: 0,
      refreshSilent: false
    });
    await flushPromises();

    const pending = deferred<typeof TOTAL_FRAME>();
    state.executeMock.mockReturnValue(pending.promise);
    await wrapper.setProps({ refreshToken: 1, refreshSilent: true });
    await nextTick();

    expect(skeletonVisible(wrapper)).toBe(false);

    pending.resolve(TOTAL_FRAME);
    await flushPromises();
    expect(wrapper.find(".text-3xl").text()).toBe("7");
  });

  it("手动刷新（非静默）：保留骨架，加载完成后收起", async () => {
    const wrapper = mountCard(NUMBER_CARD, { refreshToken: 0 });
    await flushPromises();

    const pending = deferred<typeof TOTAL_FRAME>();
    state.executeMock.mockReturnValue(pending.promise);
    await wrapper.setProps({ refreshToken: 1 });
    await nextTick();

    expect(skeletonVisible(wrapper)).toBe(true);

    pending.resolve(TOTAL_FRAME);
    await flushPromises();
    expect(skeletonVisible(wrapper)).toBe(false);
  });
});

describe("ChartCard 图表尺寸超时兜底", () => {
  it("尺寸等待超时：展示可读兜底态而不是永久空白", async () => {
    state.sized = false;
    const wrapper = mountCard(BAR_CARD);
    await flushPromises();

    const error = wrapper.find('[data-testid="chart-card-error"]');
    expect(error.exists()).toBe(true);
    expect(error.text()).toContain("dashboard.loadFailed");
    expect(state.setOptionsMock).not.toHaveBeenCalled();
  });

  it("尺寸就绪：正常渲染，不进入兜底态", async () => {
    const wrapper = mountCard(BAR_CARD);
    await flushPromises();

    expect(wrapper.find('[data-testid="chart-card-error"]').exists()).toBe(
      false
    );
    expect(state.setOptionsMock).toHaveBeenCalledTimes(1);
  });
});

describe("ChartCard 指标卡分组透传", () => {
  it("带 group_by / date_trunc：走聚合并原样透传", async () => {
    mountCard({
      ...METRIC_COUNT_CARD,
      group_by: "created_time",
      date_trunc: "month"
    });
    await flushPromises();

    expect(state.executeMock).not.toHaveBeenCalled();
    const payload = state.aggregateMock.mock.calls[0][1];
    expect(payload.group_by).toBe("created_time");
    expect(payload.date_trunc).toBe("month");
    expect(payload.metric).toBe("count");
  });

  it("未配置分组：仍走 count_only（口径不变）", async () => {
    mountCard(METRIC_COUNT_CARD);
    await flushPromises();

    expect(state.executeMock).toHaveBeenCalledWith("ds-1", {
      count_only: true
    });
    expect(state.aggregateMock).not.toHaveBeenCalled();
  });
});
