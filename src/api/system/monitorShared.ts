/**
 * 系统监控协议共享类型（宿主核心与大屏/监控扩展共用的稳定契约）。
 *
 * WS 协议（`src/utils/websocket/protocol.ts`）的 `MonitorPushPayload` 直接消费这些
 * 类型；ops 监控 API（迁移后位于 `src/extensions/ops_monitor/api/system/monitor.ts`）从
 * 这里 import/re-export，避免核心反向依赖扩展目录或两边各抄一份。
 */

/** 实时指标快照（psutil 直读，卡片秒级新鲜；采集失败为 null） */
export type MonitorLive = {
  cpu_percent: number;
  cpu_load: number;
  memory_used: number;
  disk_used: number;
  swap_percent: number;
  cpu_count: number;
  process_count: number;
  net_sent_mb: number;
  net_recv_mb: number;
  /** 网卡上行速率（KB/s）；首次采集或计数器重置为 null */
  net_sent_rate: number | null;
  /** 网卡下行速率（KB/s） */
  net_recv_rate: number | null;
  boot_time: number;
};

/** 健康总览分项（资源走阈值分档，服务走探测状态） */
export type MonitorHealthItem = {
  key: string;
  group: "resource" | "service";
  label: string;
  status: "healthy" | "warning" | "critical" | "unknown";
  value?: number | null;
  unit?: string;
  threshold?: number;
  cost?: number | string;
};

export type MonitorHealth = {
  status: "healthy" | "warning" | "critical";
  score: number;
  items: MonitorHealthItem[];
  alerts: { firing: number; total_24h: number; resolved_24h: number };
  checked_at: string;
};

/** 主机资源概览 */
export type MonitorOverview = {
  live: MonitorLive | null;
  latest: {
    cpu_percent: number;
    cpu_load: number;
    memory_used: number;
    disk_used: number;
    boot_time: number;
    created_time: string;
  } | null;
  trend: {
    cpu_percent: number;
    cpu_load: number;
    memory_used: number;
    disk_used: number;
    created_time: string;
  }[];
  health: MonitorHealth | null;
};

/** 服务健康（status 与 cost 可能为探测失败原因字符串） */
export type MonitorServices = {
  db: { status: boolean; cost: number | string };
  redis: { status: boolean; cost: number | string };
  celery: { status: boolean; cost: number | string };
  status: boolean;
};

export type MonitorRedisInfo = {
  redis?: {
    version?: string;
    used_memory_human?: string;
    maxmemory_human?: string;
    connected_clients?: number;
    uptime_days?: number;
    keyspace_hits?: number;
    keyspace_misses?: number;
    hit_rate?: number | null;
    dbs?: Record<string, number>;
    status?: boolean;
    error?: string;
  };
  queues?: Record<string, number | string>;
};

export type MonitorCelery = {
  workers: {
    name: string;
    concurrency: number | string;
    active: number;
    reserved: number;
    uptime: number;
  }[];
  total: number;
  skipped?: boolean;
};

export type MonitorSlow = {
  threshold: number;
  results: {
    pk: string;
    module: string | null;
    path: string | null;
    method: string | null;
    exec_time: number;
    status_code: number | null;
    creator__username: string | null;
    created_time: string;
  }[];
};
