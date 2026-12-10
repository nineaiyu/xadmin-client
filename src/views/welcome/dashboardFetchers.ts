import { isSuccess } from "@/api/types";
import {
  getDashBoardUserTotalApi,
  getDashBoardUserActiveApi,
  getDashBoardUserLoginTotalApi,
  getDashBoardUserLoginTrendApi,
  getDashBoardUserRegisterTrendApi,
  getDashBoardTodayOperateTotalApi
} from "@/api/system/dashboard";
import { operationLogApi } from "@/api/audit/logs/operation";
import { aiAssistantApi } from "@/api/ai/ai";
import {
  fillTrendCard,
  cumulativeTrend,
  toActiveCard,
  trendCounts
} from "./dashboardCards";
import type { DashboardState } from "./dashboardState";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 带 scope_limited 标记的响应（数据权限无授权导致统计为空集时后端置真） */
type ScopedResult = { code?: number; scope_limited?: boolean };

/** 统计卡接口的响应：环比、总数与按天趋势 */
type TrendResult = ScopedResult & {
  code: number;
  percent: number;
  count: number;
  results?: Array<{ count?: number }>;
};

/**
 * 接口结果的落位约定：取数成功才写状态，并先汇总 scope_limited
 * （数据权限无授权时后端带该标记——聚合一次，页面顶部统一提示）；
 * 业务码失败不覆盖占位数据。
 */
function createResultSink(state: DashboardState) {
  const settle = <T extends ScopedResult>(res: T, apply: (res: T) => void) => {
    if (!isSuccess(res)) return;
    if (res.scope_limited) state.scopeLimited.value = true;
    apply(res);
  };
  return { settle };
}

/**
 * 首页各卡片取数（自 hook.tsx 抽出）：各请求独立发起，单个失败只缺对应卡片
 * （提示由 http 层统一给出），不阻断其余卡片。卡片的回填口径见 dashboardCards。
 */
export function createDashboardFetchers({
  t,
  state
}: {
  t: TFunction;
  state: DashboardState;
}) {
  const { settle } = createResultSink(state);

  /** 普通卡片：失败只置失败标记，返回的 promise 不拒绝 */
  const guard = (task: Promise<unknown>) =>
    task.catch(() => {
      state.loadFailed.value = true;
    });

  /** 列表卡：成功后由调用方把响应写进状态 */
  const loadList = <T extends ScopedResult>(
    request: Promise<T>,
    apply: (res: T) => void
  ) => guard(request.then(res => settle(res, apply)));

  /** 统计卡（chartData 固定槽位，按下标回填）：数值、环比与按天趋势 */
  const loadTrendCard = (
    index: number,
    request: Promise<TrendResult>,
    valueOf: (res: TrendResult) => number,
    dataOf: (res: TrendResult) => number[] = res => trendCounts(res.results)
  ) =>
    loadList(request, res => {
      state.chartData.value[index] = fillTrendCard(
        state.chartData.value[index],
        {
          value: valueOf(res),
          percent: res.percent,
          data: dataOf(res)
        }
      );
    });

  /** 趋势序列的最后一个值（今天）；空序列兜底 0 */
  const latest = (counts: number[]) =>
    counts.length ? counts[counts.length - 1] : 0;

  return {
    getUserActiveList: () =>
      loadList(getDashBoardUserActiveApi(), res => {
        // 重新加载时整体替换，避免重复追加历史卡片
        state.userActiveList.value = res.data.map(item =>
          toActiveCard(item, t)
        );
      }),
    getTodayOperateTotal: () =>
      loadTrendCard(0, getDashBoardTodayOperateTotalApi(), res =>
        latest(trendCounts(res.results))
      ),
    getUserTotal: () =>
      loadTrendCard(
        1,
        getDashBoardUserTotalApi(),
        res => res.count,
        // 用户人数卡展示「累计总量」的趋势，而不是窗口内的逐日增量
        res => cumulativeTrend(trendCounts(res.results), res.count)
      ),
    getUserLoginTotal: () =>
      loadTrendCard(2, getDashBoardUserLoginTotalApi(), res => res.count),
    getUserLoginList: () =>
      loadList(getDashBoardUserLoginTrendApi(), res => {
        state.userLoginList.value = res.data;
      }),
    getUserRegisterList: () =>
      loadList(getDashBoardUserRegisterTrendApi(), res => {
        state.userRegisterList.value = res.data;
      }),
    getOperateLogList: () =>
      guard(
        operationLogApi
          .list({ page: 1, size: 20, ordering: "-created_time" })
          .then(res => {
            if (isSuccess(res)) {
              state.operateLogList.value = res.data?.results ?? [];
            }
          })
      ),
    /**
     * AI 日报卡：开关关闭时后端只回 enabled=false（卡不渲染）。失败静默——
     * 该卡是增强项，不计入 loadFailed（普通用户无 AI 权限时请求根本不发，
     * 见 hook.tsx 的 hasAuth 门）。
     */
    getDailyReport: () =>
      aiAssistantApi
        .dailyReport()
        .then(res => {
          if (isSuccess(res) && res.data?.enabled) {
            state.dailyReport.value = res.data;
          }
        })
        .catch(() => undefined)
  };
}
