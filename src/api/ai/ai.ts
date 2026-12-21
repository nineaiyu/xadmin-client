/**
 * 内核共享契约：核心欢迎页 AI 日报 / AiMessageBlock 等直接消费。
 * 可选功能扩展（AI 助手 / 知识库等）必须从这里复用类型与端点，不要复制；
 * 若后续整块迁入扩展，需走内核共享层或 extension point。
 */
import { BaseApi, ViewBaseApi } from "@/api/base";
import type { DetailResult } from "@/api/types";

import type { ConnectivityTaskResult } from "./types";

export type * from "./types";
export { aiAssistantApi } from "./assistant";

export const aiConfigApi = new ViewBaseApi("/api/ai/assistant/config");

class AiProfileApi extends BaseApi {
  /** 激活档案（全局至多一个，供全部 AI 功能使用） */
  activate = (pk: string) => {
    return this.request<DetailResult>(
      "post",
      {},
      {},
      `${this.baseApi}/${pk}/activate`
    );
  };
  /** 停用档案（回落 Setting 历史配置） */
  deactivate = (pk: string) => {
    return this.request<DetailResult>(
      "post",
      {},
      {},
      `${this.baseApi}/${pk}/deactivate`
    );
  };
  /** 按档案持久化值真实 ping 一次 LLM（外呼已在 celery 执行，返回 task_id） */
  test = (pk: string) => {
    return this.request<ConnectivityTaskResult>(
      "post",
      {},
      {},
      `${this.baseApi}/${pk}/test`
    );
  };

  /** 连通性测试结论回读（task_id 来自 test，PENDING/STARTED 表示仍在执行） */
  testResult = (pk: string, taskId: string) => {
    return this.request<ConnectivityTaskResult>(
      "get",
      { task_id: taskId },
      {},
      `${this.baseApi}/${pk}/test-result`
    );
  };
  /** 能力探测：JSON / 原生工具调用 / 思考内容（可选多模态），结果落档案画像 */
  probe = (
    pk: string,
    data?: { capabilities?: string[]; vision?: boolean }
  ) => {
    // eager/测试环境直接回能力字典；生产返回 {task_id,state}（data 内）
    return this.request<{
      code?: number;
      detail?: string;
      data?:
        | Record<string, { ok?: boolean } | undefined>
        | { task_id: string; state: string };
    }>("post", {}, data ?? {}, `${this.baseApi}/${pk}/probe`);
  };
}

export const aiProfileApi = new AiProfileApi("/api/ai/profiles");

export const listAiProfileRows = <T>(body: unknown): T[] =>
  (((body as { data?: { results?: T[] } })?.data?.results ?? []) as T[]) || [];
