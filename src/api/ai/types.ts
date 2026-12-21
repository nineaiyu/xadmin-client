/**
 * 内核共享契约类型：核心欢迎页 AI 日报 / AiMessageBlock 等直接消费。
 * 可选功能扩展必须从这里复用类型，不要复制；若后续整块迁入扩展，
 * 需走内核共享层或 extension point。
 */
import type { DetailResult } from "@/api/types";
import type { SseStreamEvents } from "@/utils/sse";

/**
 * AI 平台 API 类型定义（自 ai.ts 拆出，行数门禁）：直接类型、配置档案、
 * 用量账本、助手消息与会话、流式事件契约。
 */

export type ConnectivityTaskResult = DetailResult<{
  task_id: string;
  state: string;
  ok?: boolean;
  detail?: string;
}>;

/** AI 使用/二开助手 */
export type AiStatus = {
  enabled: boolean;
  configured: boolean;
  chunks: number;
  synced_at: string;
  /** 受限动作：灰度开启且当前用户有可用动作时为 true */
  action_enabled?: boolean;
  actions?: { key: string; label: string }[];
};

/** 受限动作草稿（LLM 产出、服务端校验后的结构，执行前需用户确认） */
export type AiActionDraft = {
  action: string;
  label: string;
  params: Record<string, unknown>;
  summary: string;
  requires_approval: boolean;
};

export type AiSource = { title: string; path: string; chunk_index: number };

export type AiAskResult = { answer: string; sources: AiSource[] };

/** 助手页（左右分栏）三入口标识：文档问答 / 数据查询 / 指令执行 */
export type AiConsoleFeature = "docs" | "nl" | "action";

/** 助手页会话（同一用户同一入口下的独立话题） */
export type AiConversationItem = {
  id: string;
  feature: AiConsoleFeature;
  title: string;
  updated_time: string;
  message_count?: number;
};

/** 服务端持久化的助手消息（AiChatMessage；历史与流式 done 共用同一份契约） */
export type AiConsoleMessage = {
  id: number;
  feature: AiConsoleFeature;
  role: "user" | "assistant" | "system";
  content: string;
  reasoning: string;
  /** 回答反馈（仅 assistant）：up / down / 空 = 未评价 */
  feedback?: "" | "up" | "down";
  conversation_id?: string;
  extra: {
    /** 文档问答引用出处 */
    sources?: AiSource[];
    /** NL 查询解释结果（草稿卡片） */
    nl?: NlInterpretResult;
    /** NL 查询运行结果（明细表 / 聚合序列） */
    nl_run?: {
      columns?: string[];
      rows?: Record<string, unknown>[];
      series?: { name: string; value: number }[];
      total?: number;
    };
    /** 受限动作草稿（确认卡片；单动作契约） */
    action_draft?: AiActionDraft;
    /** 受限动作草稿数组（多步串联，一次对话多个动作逐项确认） */
    action_drafts?: AiActionDraft[];
    /** 动作执行结果 */
    action_result?: Record<string, unknown>;
    /** 流中断标记（部分内容保留的原因） */
    partial?: string;
    /** 系统级错误消息 */
    error?: boolean;
    no_answer?: boolean;
  };
  created_time: string;
};

/** 统一工具目录条目（MCP tools/list 等价：标准化能力描述） */
export type AiToolItem = {
  name: string;
  description: string;
  inputSchema: {
    type: string;
    properties: Record<string, unknown>;
    required: string[];
  };
};

export type AiToolsResult = { action_enabled: boolean; tools: AiToolItem[] };

/** AI 日报卡（首页）：指标实时聚合 + 最近一期 LLM 摘要（缓存） */
export type AiDailyReport = {
  enabled: boolean;
  metrics?: {
    approval_pending: number;
    monitor_firing: number;
    error_requests_24h: number;
    task_failed_24h: number;
    ai_calls_24h: number;
    ai_tokens_24h: number;
  };
  /** 异常项点击直达路径（router.push 用；与菜单种子同源） */
  links?: Record<string, string>;
  summary?: string;
  /** 摘要生成失败的可读原因（摘要为空时提示降级） */
  summary_error?: string;
  /** 摘要生成时间（ISO；空 = 尚未生成） */
  generated_at?: string;
};

/** 调用观测：近 N 天聚合（数据源 OperationLog auth_type=ai） */
export type AiMetrics = {
  days: number;
  total: number;
  success: number;
  failed: number;
  by_module: { module: string; label: string; count: number }[];
  top_users: { username: string; count: number }[];
  tokens: { prompt: number; completion: number; total: number };
};

export type NlQueryDsl = {
  dataset: string;
  mode: "rows" | "aggregate";
  filters: { field: string; op: string; value: unknown }[];
  limit: number;
  group_by?: string;
  metric?: string;
  date_trunc?: string;
  value_field?: string;
};

export type NlInterpretResult = {
  dsl: NlQueryDsl;
  dataset_name: string;
  preview_count: number;
  /** 预览探测命中上限（计数为下限，展示为「≥N」） */
  preview_capped?: boolean;
  mode: string;
};

export type AiStreamEvents<TDone> = SseStreamEvents<TDone>;

export type AiProfileItem = {
  pk: string;
  name: string;
  base_url: string;
  api_key_set: boolean;
  model: string;
  temperature: number | null;
  max_tokens: number | null;
  top_p: number | null;
  frequency_penalty: number | null;
  presence_penalty: number | null;
  stop: string;
  seed: number | null;
  timeout: number;
  max_retries: number;
  context_limit: number;
  persona: string;
  /** 用途（档案分流）：chat 供问答/聊天，structured 供 NL 查数/动作草稿，embedding 供向量化 */
  purpose?: "chat" | "structured" | "embedding";
  /** 能力画像（探测结果，可人工修正） */
  capabilities?: Record<string, { ok?: boolean; detail?: string } | undefined>;
  probed_at?: string | null;
  is_active: boolean;
  remark: string;
  updated_time: string;
  created_time: string;
};

/** 用量账本：档案 / 模型维度的公共统计字段（含成功率与延迟） */
export type AiUsageDimensionStat = {
  calls: number;
  failed: number;
  tokens: number;
  success_rate: number;
  /** 平均延迟（毫秒）；无数据为 null */
  avg_latency_ms: number | null;
  /** P95 延迟（毫秒）；样本不足为 null（降级给均值，前端应提示抽样不足） */
  p95_latency_ms: number | null;
  latency_samples: number;
};

export type AiUsageProfileRow = AiUsageDimensionStat & { profile_name: string };
export type AiUsageModelRow = AiUsageDimensionStat & { model: string };

/** AI 用量账本汇总 */
export type AiUsageSummary = {
  days: number;
  total_calls: number;
  total_tokens: number;
  failed: number;
  /** 成功调用数 = total_calls - failed */
  success: number;
  /** 总体成功率（百分比，1 位小数）；无调用为 0 */
  success_rate: number;
  /** 回答反馈计数（窗口内全站 assistant 消息的赞/踩） */
  feedback?: { up: number; down: number };
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  latency_samples: number;
  by_day: { day: string; calls: number; tokens: number }[];
  by_feature: { feature: string; calls: number; tokens: number }[];
  /** 双轨对照：动作草稿链路按轨道（native / prompt）的成功率统计 */
  by_track: {
    track: string;
    calls: number;
    failed: number;
    tokens: number;
    success_rate: number;
  }[];
  /** 按配置档案分布（键为空的行不入表） */
  by_profile: AiUsageProfileRow[];
  /** 按模型分布（键为空的行不入表） */
  by_model: AiUsageModelRow[];
  top_users: { username: string; calls: number; tokens: number }[];
  quota: {
    daily_calls: number;
    daily_tokens: number;
    concurrent_streams: number;
  };
  stream_slots: number;
};
