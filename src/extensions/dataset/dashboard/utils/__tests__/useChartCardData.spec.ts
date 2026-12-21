import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";

/**
 * 卡片取数 / 推送帧注入（自 ChartCard 抽出的数据状态）：
 * 三路取数口径（number / metric / 图表）、竞态守卫、错误态收敛、WS 帧与联动互斥。
 */

const state = vi.hoisted(() => ({
  executeMock: vi.fn(),
  aggregateMock: vi.fn(),
  /** 图表尺寸等待结果（缺省就绪；超时分支用例单独改） */
  sized: true
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/extensions/dataset/api/dataset/datasets", () => ({
  datasetApi: { execute: state.executeMock, aggregate: state.aggregateMock }
}));
vi.mock("@/utils/chart", () => ({
  waitChartSized: vi.fn(() => Promise.resolve(state.sized))
}));

import { useChartCardData } from "../useChartCardData";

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

const TOTAL_RES = { code: 1000, data: { columns: [], rows: [], total: 42 } };

const SERIES = [{ name: "A", value: 3, raw: 1 }];

const SERIES_RES = {
  code: 1000,
  data: { name: "x", metric: "count", series: SERIES }
};

/** 手工可控的挂起请求：用于观察并发 / 在途请求被作废的时序 */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(
  card: DashboardCard,
  filters?: { field: string; op: "exact"; value: unknown }[]
) {
  const setOptions = vi.fn();
  const resize = vi.fn();
  const emitted: ({ name: string; raw?: unknown } | null)[] = [];
  const filterRef = ref(filters);
  const data = useChartCardData({
    card: () => card,
    filters: () => filterRef.value,
    buildOptions: result => ({ series: [{ data: result.series }] }),
    resolveEl: () => undefined,
    resize,
    setOptions,
    getInstance: () => null,
    theme: ref("light"),
    drillable: () => false,
    emitDrill: point => emitted.push(point),
    runWithLoading: task => task()
  });
  return { ...data, setOptions, resize, emitted, filterRef };
}

beforeEach(() => {
  state.executeMock.mockReset().mockResolvedValue(TOTAL_RES);
  state.aggregateMock.mockReset().mockResolvedValue(SERIES_RES);
  state.sized = true;
});

describe("三路取数口径", () => {
  it("number 卡：count_only 只读 total", async () => {
    const { loadData, total, errorMsg } = setup(NUMBER_CARD);
    await loadData();

    expect(state.executeMock).toHaveBeenCalledWith("ds-1", {
      count_only: true,
      filters: undefined
    });
    expect(total.value).toBe(42);
    expect(errorMsg.value).toBe("");
  });

  it("metric count 卡（无分组）：同样走 count_only", async () => {
    const { loadData, total } = setup(METRIC_COUNT_CARD);
    await loadData();

    expect(state.executeMock).toHaveBeenCalledTimes(1);
    expect(total.value).toBe(42);
  });

  it("metric sum 卡：无分组纯聚合，取首个单值", async () => {
    state.aggregateMock.mockResolvedValue({
      code: 1000,
      data: { name: "x", metric: "sum", series: [{ name: "Total", value: 9 }] }
    });
    const card: DashboardCard = {
      ...METRIC_COUNT_CARD,
      metric: "sum",
      value_field: "price"
    };
    const { loadData, total } = setup(card);
    await loadData();

    // 非 count 且无分组：走无分组纯聚合，不落 count_only 分支
    expect(state.executeMock).not.toHaveBeenCalled();
    expect(state.aggregateMock).toHaveBeenCalledWith("ds-1", {
      group_by: "",
      metric: "sum",
      value_field: "price",
      filters: undefined
    });
    expect(total.value).toBe(9);
  });

  it("图表卡：聚合并渲染（先重算尺寸再 set）", async () => {
    const { loadData, setOptions, resize } = setup(BAR_CARD);
    await loadData();

    expect(state.aggregateMock).toHaveBeenCalledWith("ds-1", {
      group_by: "gender",
      metric: "count",
      date_trunc: undefined,
      value_field: undefined,
      filters: undefined
    });
    expect(resize).toHaveBeenCalledTimes(1);
    expect(setOptions).toHaveBeenCalledTimes(1);
  });
});

describe("错误态收敛", () => {
  it("业务码非 1000：展示服务端 detail", async () => {
    state.executeMock.mockResolvedValue({ code: 1001, detail: "无权限" });
    const { loadData, errorMsg } = setup(NUMBER_CARD);
    await loadData();

    expect(errorMsg.value).toBe("无权限");
  });

  it("业务失败且无 detail：回落 i18n 文案", async () => {
    state.aggregateMock.mockResolvedValue({ code: 1001 });
    const { loadData, errorMsg } = setup(BAR_CARD);
    await loadData();

    expect(errorMsg.value).toBe("dashboard.loadFailed");
  });

  it("尺寸等待超时：落可读兜底态且不渲染", async () => {
    state.sized = false;
    const { loadData, errorMsg, setOptions } = setup(BAR_CARD);
    await loadData();

    expect(errorMsg.value).toBe("dashboard.loadFailed");
    expect(setOptions).not.toHaveBeenCalled();
  });

  it("网络异常：归一为可读文案", async () => {
    state.executeMock.mockRejectedValue(new Error("boom"));
    const { loadData, errorMsg } = setup(NUMBER_CARD);
    await loadData();

    expect(errorMsg.value).toContain("boom");
  });
});

describe("竞态守卫", () => {
  it("过期响应不覆盖最新结果", async () => {
    const first = deferred<typeof TOTAL_RES>();
    const second = deferred<typeof TOTAL_RES>();
    state.executeMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { loadData, total } = setup(NUMBER_CARD);
    const pendingFirst = loadData();
    const pendingSecond = loadData();

    second.resolve({ code: 1000, data: { columns: [], rows: [], total: 7 } });
    await pendingSecond;
    first.resolve({ code: 1000, data: { columns: [], rows: [], total: 3 } });
    await pendingFirst;

    expect(total.value).toBe(7);
  });
});

describe("WS 推送帧注入（applyData）", () => {
  it("execute 帧：免拉直渲数字", async () => {
    const { loadData, applyData, total } = setup(NUMBER_CARD);
    await loadData();
    state.executeMock.mockClear();

    await applyData({ kind: "execute", data: { total: 999 } });

    expect(state.executeMock).not.toHaveBeenCalled();
    expect(total.value).toBe(999);
  });

  it("aggregate 帧：metric 卡取首值渲染大数字", async () => {
    const { loadData, applyData, total } = setup(METRIC_COUNT_CARD);
    await loadData();

    await applyData({
      kind: "aggregate",
      data: {
        name: "x",
        metric: "count",
        series: [{ name: "Total", value: 5 }]
      }
    });

    expect(total.value).toBe(5);
  });

  it("aggregate 帧：图表卡走同一渲染路径", async () => {
    const { loadData, applyData, setOptions } = setup(BAR_CARD);
    await loadData();
    setOptions.mockClear();

    await applyData({ kind: "aggregate", data: SERIES_RES.data });

    expect(setOptions).toHaveBeenCalledTimes(1);
  });

  it("带 detail 的失败帧：显式错误文案", async () => {
    const { loadData, applyData, errorMsg } = setup(NUMBER_CARD);
    await loadData();

    await applyData({ kind: "execute", detail: "字段无权限" });

    expect(errorMsg.value).toBe("字段无权限");
  });

  it("联动生效：丢弃未过滤帧并按当前 filters 静默重拉", async () => {
    const { loadData, applyData, total, refreshingCount } = setup(NUMBER_CARD, [
      { field: "category", op: "exact", value: 0 }
    ]);
    await loadData();
    state.executeMock.mockResolvedValue({
      code: 1000,
      data: { columns: [], rows: [], total: 7 }
    });

    await applyData({ kind: "execute", data: { total: 999 } });

    // 重拉是静默的（不阻塞帧注入）：等它落地后再断言
    await vi.waitFor(() => expect(total.value).toBe(7));
    expect(state.executeMock).toHaveBeenCalledTimes(2);
    expect(state.executeMock).toHaveBeenLastCalledWith("ds-1", {
      count_only: true,
      filters: [{ field: "category", op: "exact", value: 0 }]
    });
    expect(refreshingCount.value).toBe(0);
  });

  it("帧注入作废在途请求：早发晚到的响应不覆盖帧数据", async () => {
    const slow = deferred<typeof TOTAL_RES>();
    state.executeMock.mockReturnValueOnce(slow.promise);
    const { loadData, applyData, total } = setup(NUMBER_CARD);

    const pending = loadData();
    await applyData({ kind: "execute", data: { total: 999 } });
    slow.resolve(TOTAL_RES);
    await pending;

    expect(total.value).toBe(999);
  });
});
