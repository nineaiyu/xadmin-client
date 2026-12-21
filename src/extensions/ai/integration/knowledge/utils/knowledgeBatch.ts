import { isSuccess } from "@/api/types";
import { knowledgeApi } from "@/extensions/ai/api/ai/knowledge";
import { normalizeError } from "@/utils/apiError";
import type { UploadPayload } from "./knowledgePayload";

/**
 * 批量上传（逐文档提交，复用单文档接口的同名覆盖语义）：
 * 返回成功数与总数，调用方负责提示与列表刷新。
 */
export async function uploadBatch(
  payloads: UploadPayload[]
): Promise<{ ok: number; total: number }> {
  let ok = 0;
  for (const payload of payloads) {
    const res = await knowledgeApi
      .upload(payload.name, payload)
      .catch(normalizeError);
    if (isSuccess(res)) ok += 1;
  }
  return { ok, total: payloads.length };
}
