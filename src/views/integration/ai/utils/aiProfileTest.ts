import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { aiProfileApi } from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";

/** 轮询间隔与总等待：外呼在 celery 执行，正常 1~3 秒出结论，60 秒是兜底上限 */
const POLL_INTERVAL = 1_500;
const POLL_TIMEOUT = 60_000;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** 档案异步任务（连通性测试 / 能力探测）的最终结论 */
export type ProfileTaskOutcome = {
  ok?: boolean;
  detail?: string;
  /** 能力探测画像（probe 任务返回；test 任务无该键） */
  result?: Record<string, { ok?: boolean } | undefined>;
};

type SubmitResult = {
  code: number;
  detail?: string;
  data?: unknown;
};

/**
 * 档案异步任务通用流程：提交 → eager 直出结论 / 生产按 task_id 轮询 test-result。
 *
 * 两个任务（test / probe）共用同一套「提交 + 回读」协议（登记归属、按需轮询、
 * 超时兜底）；失败以可读文案提示并返回 null，不产生未处理的 Promise 拒绝。
 */
export async function runProfileTask(
  pk: string,
  submit: () => Promise<SubmitResult>,
  texts: { timeout: string }
): Promise<ProfileTaskOutcome | null> {
  const submitted = (await submit().catch(normalizeError)) as SubmitResult;
  if (!isSuccess(submitted)) {
    if (submitted.detail)
      message(String(submitted.detail), { type: "warning" });
    return null;
  }
  const first = submitted.data as ProfileTaskOutcome & {
    task_id?: string;
    state?: string;
  };
  if (first?.state === "SUCCESS") return first;
  const taskId = first?.task_id;
  if (!taskId) return null;

  const deadline = Date.now() + POLL_TIMEOUT;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL);
    const polled = await aiProfileApi.testResult(pk, taskId).catch(() => null);
    if (!polled || !isSuccess(polled)) continue;
    const data = polled.data as ProfileTaskOutcome & { state?: string };
    if (data.state === "SUCCESS") return data;
    if (data.state === "FAILURE") {
      return { ok: false, detail: data.detail || texts.timeout };
    }
  }
  message(texts.timeout, { type: "warning" });
  return null;
}

/**
 * 连通性测试：全程「测试中…」常驻提示，完成后按结论给可读结果
 * （eager 环境提交响应里已带最终结论，直接消费不轮询）。
 */
export async function runProfileTest(
  pk: string,
  texts: { ok: string; fail: string; timeout: string; running: string }
): Promise<void> {
  const running = message(texts.running, { type: "info", duration: 0 });
  try {
    const outcome = await runProfileTask(
      pk,
      () => aiProfileApi.test(pk) as Promise<SubmitResult>,
      texts
    );
    if (outcome === null) return;
    message(String(outcome.detail || (outcome.ok ? texts.ok : texts.fail)), {
      type: outcome.ok ? "success" : "warning"
    });
  } finally {
    running.close();
  }
}
