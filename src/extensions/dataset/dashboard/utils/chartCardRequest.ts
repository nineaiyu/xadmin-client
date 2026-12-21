import { isSuccess } from "@/api/types";
import {
  datasetApi,
  type AggregateResult,
  type DashboardCard,
  type ExecuteResult
} from "@/extensions/dataset/api/dataset/datasets";

/** 请求级联动过滤（与数据集定义 filters 叠加，服务端 validate_filters 再校验） */
export type CardRequestFilter = { field: string; op: "exact"; value: unknown };

/**
 * 取数结果三态：单值（数字 / 指标卡 total）、图表序列（aggregate）、业务失败
 * （error，只带原始 detail——文案兜底与 i18n 由调用方收口）。
 */
export type CardRequestResult =
  | { kind: "total"; total: number }
  | { kind: "aggregate"; result: AggregateResult }
  | { kind: "error"; detail: unknown };

/** 数字 / 计数卡：count_only 只读 total（服务端跳过全量行物化） */
async function requestTotal(
  card: DashboardCard,
  filters?: CardRequestFilter[]
): Promise<CardRequestResult> {
  const res = await datasetApi.execute<ExecuteResult>(card.dataset, {
    count_only: true,
    filters
  });
  return isSuccess(res)
    ? { kind: "total", total: Number(res.data?.total ?? 0) }
    : { kind: "error", detail: res.detail };
}

/**
 * 指标卡：无分组 / 无时间粒度时，count 走 count_only、sum/avg 走无分组纯聚合单值；
 * 配置了 group_by / date_trunc（仪表盘卡片或大屏指标卡窗格）时原样透传——服务端
 * WS 推送帧按窗格配置出数，这里硬编码空分组会让「推送」与「HTTP 重拉」两路不一致。
 */
async function requestMetric(
  card: DashboardCard,
  filters?: CardRequestFilter[]
): Promise<CardRequestResult> {
  const metric = card.metric ?? "count";
  if (metric === "count" && !card.group_by && !card.date_trunc) {
    return requestTotal(card, filters);
  }
  const res = await datasetApi.aggregate<AggregateResult>(card.dataset, {
    group_by: card.group_by ?? "",
    metric,
    value_field: card.value_field,
    filters,
    ...(card.date_trunc ? { date_trunc: card.date_trunc } : {})
  });
  return isSuccess(res)
    ? { kind: "total", total: Number(res.data?.series?.[0]?.value ?? 0) }
    : { kind: "error", detail: res.detail };
}

/** 图表卡：按分组聚合出序列（折线缺省按天分桶） */
async function requestSeries(
  card: DashboardCard,
  filters?: CardRequestFilter[]
): Promise<CardRequestResult> {
  const res = await datasetApi.aggregate<AggregateResult>(card.dataset, {
    group_by: card.group_by,
    metric: card.metric ?? "count",
    date_trunc:
      card.chart_type === "line" ? (card.date_trunc ?? "day") : undefined,
    value_field: card.value_field,
    filters
  });
  return isSuccess(res)
    ? { kind: "aggregate", result: res.data }
    : { kind: "error", detail: res.detail };
}

/** 卡片取数：number / metric / 图表三路分派 */
export function requestCardData(
  card: DashboardCard,
  filters?: CardRequestFilter[]
): Promise<CardRequestResult> {
  if (card.chart_type === "number") return requestTotal(card, filters);
  if (card.chart_type === "metric") return requestMetric(card, filters);
  return requestSeries(card, filters);
}
