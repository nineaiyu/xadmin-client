/**
 * 错误响应体归一：`responseType: "blob"` 时 4xx 的 body 是 Blob，
 * 400/401 等策略读 `data.detail` 只能得到空串（导出失败弹空提示）。
 * 这里把 Blob 读成文本并尽量解析为 JSON，再交给统一策略。
 */
export async function normalizeErrorBody(data: unknown): Promise<unknown> {
  if (!(data instanceof Blob)) return data;
  try {
    const text = await data.text();
    if (!text) return { detail: "" };
    try {
      return JSON.parse(text);
    } catch {
      return { detail: text };
    }
  } catch {
    return { detail: "" };
  }
}
