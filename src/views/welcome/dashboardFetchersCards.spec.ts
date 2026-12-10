import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  userLoginTotal: vi.fn(),
  userTotal: vi.fn(),
  userRegisterTrend: vi.fn(),
  userLoginTrend: vi.fn(),
  userActive: vi.fn(),
  todayOperateTotal: vi.fn(),
  operateLogList: vi.fn()
}));

vi.mock("@/api/system/dashboard", () => ({
  getDashBoardUserLoginTotalApi: () => api.userLoginTotal(),
  getDashBoardUserTotalApi: () => api.userTotal(),
  getDashBoardUserRegisterTrendApi: () => api.userRegisterTrend(),
  getDashBoardUserLoginTrendApi: () => api.userLoginTrend(),
  getDashBoardUserActiveApi: () => api.userActive(),
  getDashBoardTodayOperateTotalApi: () => api.todayOperateTotal()
}));
vi.mock("@/api/audit/logs/operation", () => ({
  operationLogApi: { list: (...args: unknown[]) => api.operateLogList(...args) }
}));

import { createDashboardFetchers } from "./dashboardFetchers";
import { createDashboardState } from "./dashboardState";

/**
 * 首页各卡片的回填口径与失败隔离（数据权限提示与 AI 日报卡见 dashboardFetchers.spec.ts）。
 */

const t = (key: string) => key;

/** 一天的趋势点 */
const trend = (count: number) => ({ count });

/** 统计卡的成功响应（环比 + 按天趋势） */
const trendOk = (patch: Record<string, unknown> = {}) =>
  Promise.resolve({
    code: 1000,
    detail: "",
    percent: 0,
    count: 0,
    results: [],
    scope_limited: false,
    ...patch
  });

/** 列表类接口的成功响应 */
const listOk = (data: unknown) =>
  Promise.resolve({ code: 1000, data, scope_limited: false });

/** 让七个接口全部成功返回空数据 */
function stubAllOk() {
  api.userLoginTotal.mockImplementation(() => trendOk());
  api.userTotal.mockImplementation(() => trendOk());
  api.todayOperateTotal.mockImplementation(() => trendOk());
  api.userRegisterTrend.mockImplementation(() => listOk([]));
  api.userLoginTrend.mockImplementation(() => listOk([]));
  api.userActive.mockImplementation(() => listOk([]));
  api.operateLogList.mockImplementation(() =>
    Promise.resolve({ code: 1000, data: { results: [] } })
  );
}

/** 起一份首页状态与取数器（接口兜底见 beforeEach，用例可按需覆盖单个接口） */
function setup() {
  const state = createDashboardState(t);
  const fetchers = createDashboardFetchers({ t, state });
  return { state, fetchers };
}

describe("首页统计卡回填", () => {
  beforeEach(() => {
    Object.values(api).forEach(fn => fn.mockReset());
    stubAllOk();
  });

  it("今日请求数：数值取趋势最后一天，环比带符号，折线为按天计数；名称 / 图标 / 色调沿用占位卡", async () => {
    api.todayOperateTotal.mockImplementation(() =>
      trendOk({
        percent: 12.5,
        count: 99,
        results: [trend(3), trend(5), trend(8)]
      })
    );
    const { state, fetchers } = setup();
    const placeholder = state.chartData.value[0];

    await fetchers.getTodayOperateTotal();

    expect(state.chartData.value[0]).toEqual({
      ...placeholder,
      value: 8,
      percent: "+12.5%",
      data: [3, 5, 8]
    });
  });

  it("趋势为空时数值兜底 0；环比为 0 或负数时不带 + 号", async () => {
    api.todayOperateTotal.mockImplementation(() =>
      trendOk({ percent: -5, count: 50 })
    );
    const { state, fetchers } = setup();

    await fetchers.getTodayOperateTotal();
    expect(state.chartData.value[0]).toMatchObject({
      value: 0,
      percent: "-5%",
      data: []
    });

    api.userTotal.mockImplementation(() => trendOk({ percent: 0 }));
    await fetchers.getUserTotal();
    expect(state.chartData.value[1]).toMatchObject({ percent: "0%" });
  });

  it("用户总数 / 登录总数：数值取 count，各卡按下标回填；用户总数的趋势为累计口径", async () => {
    api.userTotal.mockImplementation(() =>
      trendOk({ count: 42, percent: 3, results: [trend(1)] })
    );
    api.userLoginTotal.mockImplementation(() =>
      trendOk({ count: 77, percent: -2, results: [trend(2)] })
    );
    const { state, fetchers } = setup();

    await Promise.all([fetchers.getUserLoginTotal(), fetchers.getUserTotal()]);

    expect(state.chartData.value[1]).toMatchObject({
      value: 42,
      percent: "+3%",
      // 累计口径：窗口内新增 1，存量 41 → [42]
      data: [42]
    });
    expect(state.chartData.value[2]).toMatchObject({
      value: 77,
      percent: "-2%",
      data: [2]
    });
  });

  it("用户人数卡：无新注册的窗口回填为平在总量上的累计曲线", async () => {
    api.userTotal.mockImplementation(() =>
      trendOk({
        count: 134,
        percent: 0,
        results: [trend(0), trend(0), trend(2)]
      })
    );
    const { state, fetchers } = setup();

    await fetchers.getUserTotal();

    expect(state.chartData.value[1]).toMatchObject({
      value: 134,
      data: [132, 132, 134]
    });
  });

  it("三张统计卡互相独立：只取其中一张时其余保持占位", async () => {
    api.userLoginTotal.mockImplementation(() => trendOk({ count: 9 }));
    const { state, fetchers } = setup();
    const [requestCard, userCard] = state.chartData.value;

    await fetchers.getUserLoginTotal();

    expect(state.chartData.value[0]).toBe(requestCard);
    expect(state.chartData.value[1]).toBe(userCard);
    expect(state.chartData.value[2]).toMatchObject({ value: 9 });
  });
});

describe("首页列表回填", () => {
  beforeEach(() => {
    Object.values(api).forEach(fn => fn.mockReset());
    stubAllOk();
  });

  it("登录 / 注册趋势直接采用响应数据", async () => {
    const loginTrend = [{ day: "2026-12-06", count: 4 }];
    const registerTrend = [{ day: "2026-12-06", count: 1 }];
    api.userLoginTrend.mockImplementation(() => listOk(loginTrend));
    api.userRegisterTrend.mockImplementation(() => listOk(registerTrend));
    const { state, fetchers } = setup();

    await Promise.all([
      fetchers.getUserLoginList(),
      fetchers.getUserRegisterList()
    ]);

    expect(state.userLoginList.value).toEqual(loginTrend);
    expect(state.userRegisterList.value).toEqual(registerTrend);
  });

  it("操作日志：取最近 20 条（按创建时间倒序），结果取 data.results；缺 results 时为空数组", async () => {
    const rows = [{ id: 1 }, { id: 2 }];
    api.operateLogList.mockImplementation(() =>
      Promise.resolve({ code: 1000, data: { results: rows } })
    );
    const { state, fetchers } = setup();

    await fetchers.getOperateLogList();
    expect(api.operateLogList).toHaveBeenCalledWith({
      page: 1,
      size: 20,
      ordering: "-created_time"
    });
    expect(state.operateLogList.value).toEqual(rows);

    api.operateLogList.mockImplementation(() =>
      Promise.resolve({ code: 1000, data: {} })
    );
    await fetchers.getOperateLogList();
    expect(state.operateLogList.value).toEqual([]);
  });

  it("活跃用户卡：1 天档显示「今日」，其余为「N天」；重复取数不叠加", async () => {
    api.userActive.mockImplementation(() =>
      listOk([
        [1, 2, 3],
        [7, 6, 7]
      ])
    );
    const { state, fetchers } = setup();

    await fetchers.getUserActiveList();
    await fetchers.getUserActiveList();

    expect(
      state.userActiveList.value.map(item => [item.name, item.value])
    ).toEqual([
      ["welcome.today", [1, 2, 3]],
      ["7welcome.days", [7, 6, 7]]
    ]);
  });
});

describe("首页取数失败隔离", () => {
  beforeEach(() => {
    Object.values(api).forEach(fn => fn.mockReset());
    stubAllOk();
  });

  /** 普通卡片与其接口替身（AI 日报卡失败静默，见 dashboardFetchers.spec.ts） */
  const cards = [
    ["今日请求数", "getTodayOperateTotal", "todayOperateTotal"],
    ["用户总数", "getUserTotal", "userTotal"],
    ["登录总数", "getUserLoginTotal", "userLoginTotal"],
    ["登录趋势", "getUserLoginList", "userLoginTrend"],
    ["注册趋势", "getUserRegisterList", "userRegisterTrend"],
    ["活跃用户", "getUserActiveList", "userActive"],
    ["操作日志", "getOperateLogList", "operateLogList"]
  ] as const;

  it.each(cards)(
    "%s请求失败：置 loadFailed，返回的 promise 不拒绝",
    async (_name, method, endpoint) => {
      const { state, fetchers } = setup();
      api[endpoint].mockRejectedValue(new Error("network"));

      await expect(fetchers[method]()).resolves.toBeUndefined();
      expect(state.loadFailed.value).toBe(true);
    }
  );

  it("业务码失败（HTTP 200 但 code 非 1000）：不改状态、不置 loadFailed", async () => {
    api.userTotal.mockResolvedValue({ code: 1001, detail: "无权限" });
    const { state, fetchers } = setup();
    const before = state.chartData.value[1];

    await fetchers.getUserTotal();

    expect(state.chartData.value[1]).toBe(before);
    expect(state.loadFailed.value).toBe(false);
  });

  it("单个卡片失败不影响其它卡片落位", async () => {
    api.userTotal.mockRejectedValue(new Error("network"));
    api.userLoginTotal.mockImplementation(() => trendOk({ count: 31 }));
    const { state, fetchers } = setup();

    await Promise.all([fetchers.getUserTotal(), fetchers.getUserLoginTotal()]);

    expect(state.chartData.value[1]).toMatchObject({ value: 0 });
    expect(state.chartData.value[2]).toMatchObject({ value: 31 });
    expect(state.loadFailed.value).toBe(true);
  });

  it("落位过程抛错同样只表现为该卡失败，不外泄未处理拒绝", async () => {
    api.userActive.mockImplementation(() => listOk([null]));
    const { state, fetchers } = setup();

    await expect(fetchers.getUserActiveList()).resolves.toBeUndefined();
    expect(state.loadFailed.value).toBe(true);
  });
});
