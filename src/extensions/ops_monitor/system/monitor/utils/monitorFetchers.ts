import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { createRequestSeqGuard } from "@/utils/requestSeq";
import { message } from "@/utils/message";
import { transformI18n } from "@/plugins/i18n";
import { monitorApi } from "@/extensions/ops_monitor/api/system/monitor";
import { ALERT_RANGE } from "./monitorState";
import { applySectionResults, settleSection } from "./monitorSections";
import type {
  MonitorEventsParams,
  MonitorHistoryParams,
  MonitorResult
} from "@/extensions/ops_monitor/api/system/monitor";
import type { MonitorState } from "./monitorState";

/** HTTP 200 但业务码失败：不能按「无数据」展示——保留旧值并显式提示 */
function warnBusinessFailure(res: { detail?: string }) {
  message(String(res.detail || transformI18n("results.failed")), {
    type: "warning",
    grouping: true
  });
}

/**
 * 监控面板数据拉取（自 hook.ts 抽出）：全量面板（含 fresh 穿透短缓存）、
 * 历史趋势、阈值读写与告警记录。全量面板各区块的落位见 monitorSections。
 */
export function createMonitorFetchers(state: MonitorState) {
  /** fresh=true 时带 no_cache 参数穿透服务端 10s 短缓存（手动刷新场景） */
  const fetchAll = async (fresh = false) => {
    state.loading.value = true;
    try {
      // 面板各区块独立展示，单个接口失败不拖垮整页
      const params = fresh ? { no_cache: "1" } : undefined;
      const results = await Promise.allSettled([
        settleSection(monitorApi.overview(params)),
        settleSection(monitorApi.services(params)),
        settleSection(monitorApi.redisInfo(params)),
        settleSection(monitorApi.celery(params)),
        settleSection(monitorApi.slow(params)),
        settleSection(monitorApi.taskHealth(params)),
        settleSection(monitorApi.thresholds()),
        settleSection(monitorApi.events({ kind: "alert", range: ALERT_RANGE }))
      ]);
      applySectionResults(state, results);
    } finally {
      state.loading.value = false;
    }
  };

  /**
   * 取数落位的通用流程：成功写状态，业务码失败提示，请求异常静默
   * （含切页 / 连点筛选被路由层取消的场景），两种失败都保留旧值。
   *
   * @param isLatest 可选的新鲜度判定：过期响应（已有更新的请求）不落位也不提示
   */
  const loadQuietly = async <T>(
    request: Promise<MonitorResult<T>>,
    apply: (data: T) => void,
    isLatest: () => boolean = () => true
  ) => {
    try {
      const res = await request;
      if (!isLatest()) return;
      if (isSuccess(res)) apply(res.data);
      else warnBusinessFailure(res);
    } catch {
      // 静默：保留旧值
    }
  };

  /** 历史趋势请求序号：快速切区间/指标时旧曲线不得覆盖新筛选 */
  const historySeq = createRequestSeqGuard();

  /** 历史趋势：筛选条件由页面持有，按需拉取（无短缓存，多窗口不互相污染） */
  const fetchHistory = async (params: MonitorHistoryParams) => {
    const ticket = historySeq.start();
    state.historyLoading.value = true;
    try {
      await loadQuietly(
        monitorApi.history(params),
        data => {
          state.history.value = data;
        },
        () => historySeq.isLatest(ticket)
      );
    } finally {
      if (historySeq.isLatest(ticket)) state.historyLoading.value = false;
    }
  };

  const fetchThresholds = () =>
    loadQuietly(monitorApi.thresholds(), data => {
      state.thresholds.value = data;
    });

  /** 保存阈值：返回原始响应，由调用方按业务码提示（异常归一为失败结果） */
  const saveThresholds = (values: Record<string, number>) =>
    monitorApi.updateThresholds(values).catch(normalizeError);

  /** 告警记录（告警卡筛选联动；counts 同步回写顶部横幅口径） */
  const fetchAlerts = (params?: Omit<MonitorEventsParams, "kind">) =>
    loadQuietly(
      monitorApi.events({ kind: "alert", range: ALERT_RANGE, ...params }),
      data => {
        state.alerts.value = data.results;
        if (data.counts) state.alertCounts.value = data.counts;
      }
    );

  return {
    fetchAll,
    fetchHistory,
    fetchThresholds,
    saveThresholds,
    fetchAlerts
  };
}
