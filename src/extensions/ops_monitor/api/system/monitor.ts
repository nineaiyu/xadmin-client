import { BaseApi } from "@/api/base";
import { http } from "@/utils/http";
import type {
  MonitorCelery,
  MonitorOverview,
  MonitorRedisInfo,
  MonitorServices,
  MonitorSlow
} from "@/api/system/monitorShared";

export type {
  MonitorCelery,
  MonitorHealth,
  MonitorHealthItem,
  MonitorLive,
  MonitorOverview,
  MonitorRedisInfo,
  MonitorServices,
  MonitorSlow
} from "@/api/system/monitorShared";

/** 监控接口通用响应（ApiResponse 外壳 + 强类型 data） */
export type MonitorResult<T> = {
  code: number;
  detail: string;
  data: T;
};

export type MonitorTaskHealth = {
  window_days: number;
  total: number;
  success: number;
  failure: number;
  revoked: number;
  running: number;
  pending: number;
  success_rate: number | null;
  state: "healthy" | "degraded" | "failing";
  avg_cost_seconds: number | null;
  recent_failures: {
    pk: string;
    name: string;
    status: string;
    date_finished: string | null;
  }[];
  per_task: {
    name: string;
    total: number;
    success_rate: number | null;
  }[];
};

/** 历史趋势可选指标（百分比类与数值类分轴渲染） */
export type MonitorMetric =
  | "cpu_percent"
  | "cpu_load"
  | "memory_used"
  | "disk_used"
  | "net_sent_rate"
  | "net_recv_rate";

export type MonitorHistoryPoint = { time: string } & Partial<
  Record<MonitorMetric, number>
>;

export type MonitorMetricStat = {
  min: number | null;
  max: number | null;
  avg: number | null;
  last: number | null;
};

export type MonitorCompareStat = {
  prev_avg: number | null;
  delta: number | null;
  percent: number | null;
};

export type MonitorHistory = {
  range: {
    start: string;
    end: string;
    interval: string;
    interval_seconds: number;
    range_key: string;
  };
  metrics: MonitorMetric[];
  points: MonitorHistoryPoint[];
  summary: Partial<Record<MonitorMetric, MonitorMetricStat>>;
  compare: Partial<Record<MonitorMetric, MonitorCompareStat>>;
  raw_points: number;
};

export type MonitorHistoryParams = {
  range?: string;
  start?: string;
  end?: string;
  /** auto / 1m / 5m / 15m / 1h / 1d */
  interval?: string;
  /** 逗号分隔的多指标 */
  metrics?: string;
  compare?: string;
  /** 穿透服务端短缓存（趋势接口无缓存，保留兼容） */
  no_cache?: string;
};

export type MonitorThresholdItem = {
  key: string;
  value: number | null;
  label: string;
  help_text: string;
  min: number;
  max: number;
};

export type MonitorThresholds = {
  items: MonitorThresholdItem[];
  check_interval_seconds: number;
  changed?: string[];
};

export type MonitorAlertStatus = "firing" | "resolved";

export type MonitorAlertEvent = {
  pk: number;
  item: string;
  status: MonitorAlertStatus;
  value: number;
  threshold: number;
  message: string;
  count: number;
  first_time: string;
  last_time: string;
  resolved_time: string | null;
};

export type MonitorErrorEvent = {
  pk: string;
  module: string | null;
  path: string | null;
  method: string | null;
  status_code: number | null;
  response_code: number | null;
  exec_time: number | null;
  ipaddress: string | null;
  creator__username: string | null;
  created_time: string;
};

export type MonitorTaskEvent = {
  pk: string;
  name: string;
  status: string;
  date_start: string | null;
  date_finished: string | null;
};

export type MonitorEventKind = "alert" | "error" | "task";

export type MonitorEventsParams = {
  kind?: MonitorEventKind;
  /** 1h / 24h / 7d / 30d */
  range?: string;
  status?: MonitorAlertStatus | "";
  item?: string;
  /** 分页窗口（后端有上限，超出需翻页） */
  limit?: number;
  offset?: number;
};

/**
 * 事件响应随 kind 变化：行类型与事件类别一一对应（泛型 K 由调用方的 kind 字面量
 * 推导，免消费侧断言）；alert 额外带 counts。不传 kind（或传完整枚举）时退化为
 * 三类行的联合。
 */
export type MonitorEvents<K extends MonitorEventKind = MonitorEventKind> = {
  results: (K extends "alert"
    ? MonitorAlertEvent
    : K extends "error"
      ? MonitorErrorEvent
      : MonitorTaskEvent)[];
  total?: number;
  truncated?: boolean;
  counts?: { firing: number; total_24h: number; resolved_24h: number };
};

/** 监控导出（kind=history 趋势报表 / alerts 告警记录；type=csv|xlsx） */
export type MonitorExportParams = MonitorHistoryParams & {
  kind?: "history" | "alerts";
  type?: "csv" | "xlsx";
  status?: MonitorAlertStatus | "";
  item?: string;
};

/**
 * 系统监控面板（只读 + 告警阈值设置）；动作走自定义完整路径，
 * 仅 exportReport 依赖 http.autoDownload 的 blob 落盘能力。
 */
class MonitorApi extends BaseApi {
  overview = (params?: object) => {
    return this.request<MonitorResult<MonitorOverview>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/overview`
    );
  };
  services = (params?: object) => {
    return this.request<MonitorResult<MonitorServices>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/services`
    );
  };
  redisInfo = (params?: object) => {
    return this.request<MonitorResult<MonitorRedisInfo>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/redis-info`
    );
  };
  celery = (params?: object) => {
    return this.request<MonitorResult<MonitorCelery>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/celery`
    );
  };
  taskHealth = (params?: object) => {
    return this.request<MonitorResult<MonitorTaskHealth>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/task-health`
    );
  };
  slow = (params?: object) => {
    return this.request<MonitorResult<MonitorSlow>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/slow`
    );
  };
  history = (params?: MonitorHistoryParams) => {
    return this.request<MonitorResult<MonitorHistory>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/history`
    );
  };
  thresholds = () => {
    return this.request<MonitorResult<MonitorThresholds>>(
      "get",
      {},
      {},
      `${this.baseApi}/thresholds`
    );
  };
  updateThresholds = (data: Record<string, number>) => {
    return this.request<MonitorResult<MonitorThresholds>>(
      "put",
      {},
      data,
      `${this.baseApi}/thresholds`
    );
  };
  /** 行类型随 kind 字面量收窄（kind 省略时为三类行的联合） */
  events = <K extends MonitorEventKind = MonitorEventKind>(
    params?: MonitorEventsParams & { kind?: K }
  ) => {
    return this.request<MonitorResult<MonitorEvents<K>>>(
      "get",
      params ?? {},
      {},
      `${this.baseApi}/events`
    );
  };
  /** 报表导出（后端按 Content-Disposition 回传文件名，走 blob 落盘） */
  exportReport = (params?: MonitorExportParams) => {
    return http.autoDownload(
      `${this.baseApi}/export`,
      undefined,
      this.formatParams(params ?? {})
    );
  };
}

export const monitorApi = new MonitorApi("/api/system/monitor");
