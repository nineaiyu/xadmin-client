import { isSuccess } from "@/api/types";
import type { MonitorResult } from "@/extensions/ops_monitor/api/system/monitor";
import {
  readSectionError,
  type MonitorSection,
  type MonitorState
} from "./monitorState";

/** 区块顺序必须与全量拉取的 allSettled 数组一致（失败原因按位回填） */
export const SECTIONS: MonitorSection[] = [
  "overview",
  "services",
  "redis",
  "celery",
  "slow",
  "taskHealth",
  "thresholds",
  "alerts"
];

/**
 * 区块取数的落位约定：HTTP 200 但业务码失败同样按区块失败处理
 * （不得把缺失值覆盖进状态）——抛出与 http 层同形的错误，交给 allSettled 归集。
 */
export async function settleSection<T>(
  request: Promise<MonitorResult<T>>
): Promise<T> {
  const res = await request;
  if (!isSuccess(res)) {
    throw { response: { data: { detail: res.detail } } };
  }
  return res.data;
}

/** 把一个区块的成功结果写进状态 */
function writeSection(
  state: MonitorState,
  section: MonitorSection,
  value: unknown
) {
  switch (section) {
    case "overview":
      state.overview.value = value as typeof state.overview.value;
      break;
    case "services":
      state.services.value = value as typeof state.services.value;
      break;
    case "redis":
      state.redisInfo.value = value as typeof state.redisInfo.value;
      break;
    case "celery":
      state.celery.value = value as typeof state.celery.value;
      break;
    case "slow":
      state.slow.value = value as typeof state.slow.value;
      break;
    case "taskHealth":
      state.taskHealth.value = value as typeof state.taskHealth.value;
      break;
    case "thresholds":
      state.thresholds.value = value as typeof state.thresholds.value;
      break;
    case "alerts": {
      // counts 缺省时保留旧计数（顶部横幅口径不因分页响应而清零）
      const page = value as {
        results: typeof state.alerts.value;
        counts?: typeof state.alertCounts.value;
      };
      state.alerts.value = page.results;
      if (page.counts) state.alertCounts.value = page.counts;
      break;
    }
  }
}

/**
 * 一轮全量拉取的结果按位写回：失败区块留痕（成功则清标记）且保留旧值，
 * 页面据此把「未知」与真实 0% / 异常区分开。
 */
export function applySectionResults(
  state: MonitorState,
  results: PromiseSettledResult<unknown>[]
) {
  SECTIONS.forEach((section, index) => {
    const result = results[index];
    if (result.status === "rejected") {
      state.sectionErrors.value[section] = readSectionError(result.reason);
      return;
    }
    delete state.sectionErrors.value[section];
    writeSection(state, section, result.value);
  });
}
