/**
 * 内核共享契约（经 `@/api/ai/ai` 导出）：核心欢迎页 AI 日报 / AiMessageBlock
 * 等直接消费，可选功能扩展必须从这里复用类型与端点，不要复制；若后续整块
 * 迁入扩展，需走内核共享层或 extension point。
 */
import { BaseApi } from "@/api/base";
import type { DetailResult } from "@/api/types";
import { createSseStream } from "@/utils/sse";
import type {
  AiActionDraft,
  AiConsoleFeature,
  AiConsoleMessage,
  AiConversationItem,
  AiDailyReport,
  AiSource,
  AiStreamEvents,
  AiUsageSummary,
  NlInterpretResult
} from "./types";

/**
 * AI 助手运行时 API（问答 / NL 查数 / 动作 / 会话与消息 / 历史与反馈）。
 * 自 ai.ts 拆出（行数门禁）：配置档案与全局配置留在 ai.ts。
 */

function streamRequest<TDone>(
  url: string,
  body: unknown,
  events: AiStreamEvents<TDone>,
  signal?: AbortSignal
): Promise<void> {
  return createSseStream<TDone>(url, body, events, signal);
}

class AiAssistantApi extends BaseApi {
  status = () => {
    return this.request<DetailResult>("get", {}, {}, `${this.baseApi}/status`);
  };
  /** 观测：近 N 天用量 / 成功率 / 趋势 / 类型分布 / Top 用户 */
  metrics = (days = 30) => {
    return this.request<DetailResult>(
      "get",
      { days },
      {},
      `${this.baseApi}/metrics`
    );
  };
  /** 用量账本：按天 / 按链路 / Top 用户 + 配额配置 */
  usage = (days = 7, feature = "") => {
    return this.request<DetailResult<AiUsageSummary>>(
      "get",
      { days, feature },
      {},
      `${this.baseApi}/usage`
    );
  };
  /** 文档问答（非流式；流式请用 askStream） */
  ask = (question: string, conversationId?: string) => {
    return this.request<DetailResult>(
      "post",
      {},
      { question, conversation_id: conversationId },
      `${this.baseApi}/ask`
    );
  };
  /** 文档问答（流式）：思考增量 + 回答增量实时上屏，done 带 answer/sources/message */
  askStream = (
    question: string,
    events: AiStreamEvents<{
      answer: string;
      sources: AiSource[];
      message?: AiConsoleMessage;
    }>,
    signal?: AbortSignal,
    conversationId?: string
  ) => {
    return streamRequest<{
      answer: string;
      sources: AiSource[];
      message?: AiConsoleMessage;
    }>(
      `${import.meta.env.VITE_API_DOMAIN ?? ""}${this.baseApi}/ask/stream`,
      { question, conversation_id: conversationId },
      events,
      signal
    );
  };
  /** NL 查数解释（流式）：思考流实时展示，done 带 dsl/试算预览/持久化消息 */
  nlInterpretStream = (
    question: string,
    events: AiStreamEvents<NlInterpretResult & { message?: AiConsoleMessage }>,
    signal?: AbortSignal,
    conversationId?: string
  ) => {
    return streamRequest<NlInterpretResult & { message?: AiConsoleMessage }>(
      `${import.meta.env.VITE_API_DOMAIN ?? ""}${this.baseApi}/nl-query/interpret/stream`,
      { question, conversation_id: conversationId },
      events,
      signal
    );
  };
  /** NL 查数：NL → DSL + 试算预览 */
  nlInterpret = (question: string, conversationId?: string) => {
    return this.request<DetailResult>(
      "post",
      {},
      { question, conversation_id: conversationId },
      `${this.baseApi}/nl-query/interpret`
    );
  };
  /** NL 查数：执行试算确认后的 DSL（服务端重校验 + 审计） */
  nlRun = (dsl: object, conversationId?: string) => {
    return this.request<DetailResult>(
      "post",
      {},
      { dsl, conversation_id: conversationId },
      `${this.baseApi}/nl-query/run`
    );
  };
  /** 助手页对话历史（按会话分页，时间正序；before_id 向上翻页） */
  history = (params: {
    feature: AiConsoleFeature;
    conversation_id?: string;
    before_id?: number;
    limit?: number;
  }) => {
    return this.request<DetailResult>(
      "get",
      params,
      {},
      `${this.baseApi}/history`
    );
  };
  /** 「新对话」：清空当前入口的全部消息（追问上下文随历史清空而隔离） */
  clearHistory = (feature: AiConsoleFeature) => {
    return this.request<DetailResult<{ deleted: number }>>(
      "delete",
      { feature },
      {},
      `${this.baseApi}/history`
    );
  };
  /** 会话列表（按入口，活跃倒序，含消息数） */
  conversations = (feature: AiConsoleFeature) => {
    return this.request<DetailResult<{ results: AiConversationItem[] }>>(
      "get",
      { feature },
      {},
      `${this.baseApi}/conversations`
    );
  };
  /** 新建会话（无 id）或重命名会话（有 id） */
  saveConversation = (payload: {
    feature: AiConsoleFeature;
    id?: string;
    title?: string;
  }) => {
    return this.request<DetailResult<AiConversationItem>>(
      "post",
      {},
      payload,
      `${this.baseApi}/conversations`
    );
  };
  /** 删除会话及其消息 */
  deleteConversation = (id: string) => {
    return this.request<DetailResult<{ deleted: boolean }>>(
      "delete",
      { id },
      {},
      `${this.baseApi}/conversations`
    );
  };
  /** 删除单条消息 */
  deleteMessage = (id: number) => {
    return this.request<DetailResult<{ deleted: number }>>(
      "delete",
      { id },
      {},
      `${this.baseApi}/messages`
    );
  };
  /** 会话截断：删除 ``id >= from_id`` 的消息（编辑重发/替换式重新生成） */
  truncateMessages = (conversationId: string, fromId: number) => {
    return this.request<DetailResult<{ deleted: number }>>(
      "delete",
      { conversation_id: conversationId, from_id: fromId },
      {},
      `${this.baseApi}/messages`
    );
  };
  /** 回答反馈：点赞/点踩/取消（值 up / down / 空） */
  feedback = (messageId: number, value: "" | "up" | "down") => {
    return this.request<DetailResult<AiConsoleMessage>>(
      "post",
      {},
      { message_id: messageId, value },
      `${this.baseApi}/feedback`
    );
  };
  /** 引用原文：按知识块路径与序号回查块全文（消息出处点击溯源） */
  source = (path: string, chunkIndex: number) => {
    return this.request<
      DetailResult<{
        title: string;
        path: string;
        chunk_index: number;
        content: string;
      }>
    >("get", { path, chunk_index: chunkIndex }, {}, `${this.baseApi}/source`);
  };
  /** 统一工具目录（MCP tools/list 等价：当前用户可执行的全部系统动作） */
  tools = () => {
    return this.request<DetailResult>("get", {}, {}, `${this.baseApi}/tools`);
  };
  /** 首页 AI 日报卡（指标实时 + 摘要缓存；开关关闭时 enabled=false） */
  dailyReport = () => {
    return this.request<DetailResult<AiDailyReport>>(
      "get",
      {},
      {},
      `${this.baseApi}/daily-report`
    );
  };
  /** 指令执行草稿（流式）：思考增量 + done 带 drafts（多步串联）/ draft（单动作兜底）/ 澄清消息 */
  actionInterpretStream = (
    message: string,
    events: AiStreamEvents<{
      kind: "draft" | "message";
      draft?: AiActionDraft;
      drafts?: AiActionDraft[];
      message?: AiConsoleMessage;
    }>,
    signal?: AbortSignal,
    conversationId?: string
  ) => {
    return streamRequest<{
      kind: "draft" | "message";
      draft?: AiActionDraft;
      drafts?: AiActionDraft[];
      message?: AiConsoleMessage;
    }>(
      `${import.meta.env.VITE_API_DOMAIN ?? ""}${this.baseApi}/action/interpret/stream`,
      { message, conversation_id: conversationId },
      events,
      signal
    );
  };
  /**
   * 受限动作：执行确认后的草稿（以当前用户身份执行，服务端重校验 + 审计）。
   * 需审批的动作首次调用返回 412 + approval_required：令牌由 http 拦截器暂存，
   * 审批通过后原样重发即自动携带 X-Approval-Id。
   */
  actionExecute = (payload: {
    action: string;
    params: Record<string, unknown>;
    room_id?: number;
    message_id?: number;
    conversation_id?: string;
  }) => {
    return this.request<DetailResult>(
      "post",
      {},
      payload,
      `${this.baseApi}/action/execute`
    );
  };
}

export const aiAssistantApi = new AiAssistantApi("/api/ai/assistant");
