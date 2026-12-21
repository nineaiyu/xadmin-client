import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  overview: vi.fn(),
  services: vi.fn(),
  redisInfo: vi.fn(),
  celery: vi.fn(),
  slow: vi.fn(),
  taskHealth: vi.fn(),
  thresholds: vi.fn(),
  events: vi.fn(),
  history: vi.fn(),
  updateThresholds: vi.fn()
}));

const messageMock = vi.hoisted(() => vi.fn());

vi.mock("@/extensions/ops_monitor/api/system/monitor", () => ({
  monitorApi: apiMock
}));
vi.mock("@/utils/message", () => ({ message: messageMock }));

import { isSuccess } from "@/api/types";
import { createMonitorState } from "../monitorState";
import { createMonitorFetchers } from "../monitorFetchers";

/**
 * 监控取数器的落位与提示口径（区块失败留痕见 monitorFetchers.spec.ts）。
 */

/** 成功响应 */
const ok = <T>(data: T) => Promise.resolve({ code: 1000, data });

/** 业务码失败（HTTP 200 但 code 非 1000） */
const fail = (detail: string) =>
  Promise.resolve({ code: 1001, detail, data: null });

type SectionKey =
  | "overview"
  | "services"
  | "redisInfo"
  | "celery"
  | "slow"
  | "taskHealth"
  | "thresholds"
  | "events";

/** 八个区块各给一份可区分的数据，返回这份数据供断言 */
function stubDistinct() {
  const data = {
    overview: { live: { cpu: 1 }, latest: null, trend: [], health: null },
    services: [{ name: "nginx" }],
    redisInfo: { used_memory: 1 },
    celery: { workers: [{ name: "w1" }], total: 3 },
    slow: { threshold: 1.5, results: [{ id: 1 }] },
    taskHealth: { failing: 2 },
    thresholds: { cpu: 80 },
    events: {
      results: [{ id: 9 }],
      counts: { firing: 2, total_24h: 5, resolved_24h: 3 }
    }
  };
  (Object.keys(data) as SectionKey[]).forEach(key => {
    apiMock[key].mockImplementation(() => ok(data[key]));
  });
  return data;
}

/** 业务码失败时的提示形态 */
const WARNING = { type: "warning", grouping: true };

describe("监控全量拉取", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stubDistinct();
  });

  it("八个区块各自落位，告警计数同步回写", async () => {
    const data = stubDistinct();
    const state = createMonitorState();

    await createMonitorFetchers(state).fetchAll();

    expect(state.overview.value).toEqual(data.overview);
    expect(state.services.value).toEqual(data.services);
    expect(state.redisInfo.value).toEqual(data.redisInfo);
    expect(state.celery.value).toEqual(data.celery);
    expect(state.slow.value).toEqual(data.slow);
    expect(state.taskHealth.value).toEqual(data.taskHealth);
    expect(state.thresholds.value).toEqual(data.thresholds);
    expect(state.alerts.value).toEqual(data.events.results);
    expect(state.alertCounts.value).toEqual(data.events.counts);
    expect(state.sectionErrors.value).toEqual({});
  });

  it("手动刷新（fresh）带 no_cache=1 穿透短缓存；阈值与告警记录不带", async () => {
    const state = createMonitorState();

    await createMonitorFetchers(state).fetchAll(true);

    for (const key of [
      "overview",
      "services",
      "redisInfo",
      "celery",
      "slow",
      "taskHealth"
    ] as const) {
      expect(apiMock[key]).toHaveBeenCalledWith({ no_cache: "1" });
    }
    expect(apiMock.thresholds).toHaveBeenCalledWith();
    expect(apiMock.events).toHaveBeenCalledWith({ kind: "alert", range: "7d" });
  });

  it("告警响应没有 counts 时保留旧计数", async () => {
    apiMock.events.mockImplementation(() => ok({ results: [] }));
    const state = createMonitorState();
    const before = state.alertCounts.value;

    await createMonitorFetchers(state).fetchAll();

    expect(state.alerts.value).toEqual([]);
    expect(state.alertCounts.value).toBe(before);
  });

  it("取数期间 loading 置真，结束后复位（有区块失败也复位）", async () => {
    let release!: (value: unknown) => void;
    apiMock.slow.mockImplementation(
      () => new Promise(resolve => (release = resolve))
    );
    apiMock.services.mockRejectedValue(new Error("boom"));
    const state = createMonitorState();

    const pending = createMonitorFetchers(state).fetchAll();
    expect(state.loading.value).toBe(true);

    release({ code: 1000, data: null });
    await pending;
    expect(state.loading.value).toBe(false);
    expect(state.sectionErrors.value.services).toBe("boom");
  });
});

describe("监控历史趋势", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("成功时落位，加载态随请求起落", async () => {
    const history = { rows: [{ day: "2026-12-06" }] };
    apiMock.history.mockImplementation(() => ok(history));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    const pending = fetchers.fetchHistory({ range: "7d" });
    expect(state.historyLoading.value).toBe(true);
    await pending;

    expect(apiMock.history).toHaveBeenCalledWith({ range: "7d" });
    expect(state.history.value).toEqual(history);
    expect(state.historyLoading.value).toBe(false);
  });

  it("业务码失败：保留旧数据并提示后端给的原因", async () => {
    const previous = { rows: [{ day: "昨天" }] };
    apiMock.history
      .mockImplementationOnce(() => ok(previous))
      .mockImplementation(() => fail("时间范围过大"));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    // 先成功一次留下旧数据，再失败
    await fetchers.fetchHistory({});
    await fetchers.fetchHistory({});

    expect(state.history.value).toEqual(previous);
    expect(messageMock).toHaveBeenCalledWith("时间范围过大", WARNING);
    expect(state.historyLoading.value).toBe(false);
  });

  it("业务码失败且没有原因：回退通用失败文案", async () => {
    apiMock.history.mockResolvedValue({ code: 1001, detail: "" });
    const state = createMonitorState();

    await createMonitorFetchers(state).fetchHistory({});

    expect(messageMock).toHaveBeenCalledWith(
      expect.stringMatching(/\S/),
      WARNING
    );
  });

  it("请求异常静默：保留旧数据、不提示（切页 / 连点被路由层取消的场景）", async () => {
    const previous = { rows: [{ day: "前天" }] };
    apiMock.history
      .mockImplementationOnce(() => ok(previous))
      .mockRejectedValue(new Error("canceled"));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    // 先成功一次留下旧数据，再异常
    await fetchers.fetchHistory({});
    await fetchers.fetchHistory({});

    expect(state.history.value).toEqual(previous);
    expect(messageMock).not.toHaveBeenCalled();
    expect(state.historyLoading.value).toBe(false);
  });

  it("快速切区间：旧请求后到的响应不覆盖新曲线，也不提前收口加载态", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    apiMock.history.mockImplementation(
      () => new Promise(resolve => resolvers.push(resolve))
    );
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    const slow = fetchers.fetchHistory({ range: "24h" });
    const fast = fetchers.fetchHistory({ range: "7d" });

    resolvers[1]({ code: 1000, data: { rows: [{ day: "new" }] } });
    await fast;
    expect(state.history.value).toEqual({ rows: [{ day: "new" }] });
    expect(state.historyLoading.value).toBe(false);

    resolvers[0]({ code: 1000, data: { rows: [{ day: "old" }] } });
    await slow;
    expect(state.history.value).toEqual({ rows: [{ day: "new" }] });
    expect(state.historyLoading.value).toBe(false);
    expect(messageMock).not.toHaveBeenCalled();
  });
});

describe("监控阈值与告警记录", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("阈值单独拉取：成功落位", async () => {
    apiMock.thresholds.mockImplementation(() => ok({ cpu: 90 }));
    const state = createMonitorState();

    await createMonitorFetchers(state).fetchThresholds();

    expect(state.thresholds.value).toEqual({ cpu: 90 });
  });

  it("阈值业务码失败：保留旧值并提示；请求异常静默", async () => {
    apiMock.thresholds.mockImplementationOnce(() => ok({ cpu: 10 }));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    // 先成功一次留下旧值，再失败
    await fetchers.fetchThresholds();
    apiMock.thresholds.mockImplementation(() => fail("只读权限"));
    await fetchers.fetchThresholds();
    expect(state.thresholds.value).toEqual({ cpu: 10 });
    expect(messageMock).toHaveBeenCalledWith("只读权限", WARNING);

    messageMock.mockClear();
    apiMock.thresholds.mockRejectedValue(new Error("canceled"));
    await fetchers.fetchThresholds();
    expect(state.thresholds.value).toEqual({ cpu: 10 });
    expect(messageMock).not.toHaveBeenCalled();
  });

  it("保存阈值：返回原始响应由调用方提示；请求异常归一为失败结果", async () => {
    apiMock.updateThresholds.mockResolvedValue({ code: 1000, detail: "ok" });
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    await expect(fetchers.saveThresholds({ cpu: 70 })).resolves.toEqual({
      code: 1000,
      detail: "ok"
    });
    expect(apiMock.updateThresholds).toHaveBeenCalledWith({ cpu: 70 });

    apiMock.updateThresholds.mockRejectedValue(new Error("网络异常"));
    const failed = await fetchers.saveThresholds({ cpu: 70 });
    expect(isSuccess(failed)).toBe(false);
    expect(failed.detail).toBe("网络异常");
  });

  it("告警记录：固定 kind 与默认窗口，调用侧可覆盖；成功回写列表与计数", async () => {
    const page = {
      results: [{ id: 3 }],
      counts: { firing: 1, total_24h: 4, resolved_24h: 3 }
    };
    apiMock.events.mockImplementation(() => ok(page));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    await fetchers.fetchAlerts();
    expect(apiMock.events).toHaveBeenLastCalledWith({
      kind: "alert",
      range: "7d"
    });
    await fetchers.fetchAlerts({ range: "24h", status: "firing" });
    expect(apiMock.events).toHaveBeenLastCalledWith({
      kind: "alert",
      range: "24h",
      status: "firing"
    });
    expect(state.alerts.value).toEqual(page.results);
    expect(state.alertCounts.value).toEqual(page.counts);
  });

  it("告警记录业务码失败：保留旧值并提示（不能按「无告警」展示）", async () => {
    apiMock.events
      .mockImplementationOnce(() => ok({ results: [{ id: 1 }] }))
      .mockImplementation(() => fail("查询失败"));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    // 先成功一次留下旧值，再失败
    await fetchers.fetchAlerts();
    await fetchers.fetchAlerts();

    expect(state.alerts.value).toEqual([{ id: 1 }]);
    expect(messageMock).toHaveBeenCalledWith("查询失败", WARNING);
  });

  it("告警记录请求异常静默：保留旧值", async () => {
    apiMock.events
      .mockImplementationOnce(() => ok({ results: [{ id: 1 }] }))
      .mockRejectedValue(new Error("canceled"));
    const state = createMonitorState();
    const fetchers = createMonitorFetchers(state);

    // 先成功一次留下旧值，再异常
    await fetchers.fetchAlerts();
    await fetchers.fetchAlerts();

    expect(state.alerts.value).toEqual([{ id: 1 }]);
    expect(messageMock).not.toHaveBeenCalled();
  });
});
