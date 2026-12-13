import { expect, test } from "@playwright/test";

import { BACKEND_URL, getAccessToken, login } from "./helpers";

/**
 * 知识库上传 → 检索 → 停用的闭环（管理站真实接口链路）。
 *
 * 用例自建唯一词元的文档并在结束时删除（双浏览器共享同一套种子库，必须幂等）：
 * 1) 上传文本文档（同名覆盖语义走既有多篇 spec，此处只验新文档生效）；
 * 2) 检索测试台命中该文档（词频通道：唯一 ASCII 词元 + 中文词元凑够命中阈值）；
 * 3) 批量停用后该文档退出检索（分块被移除，问答不再召回）；
 * 4) 清理：删除文档，避免影响其它 spec 的检索口径。
 */

const DOCS_URL = `${BACKEND_URL}/api/ai/knowledge-documents`;

function authHeaders(token: string) {
  return { Authorization: `Bearer ${token}` };
}

test("知识库：上传生效 → 检索命中 → 停用退出检索", async ({ page }) => {
  await login(page);
  const token = await getAccessToken(page);
  const headers = authHeaders(token);
  const suffix = Math.random().toString(36).slice(2, 8);
  const keyword = `e2e${suffix}`;
  const name = `E2E检索-${keyword}`;
  let pk = "";

  try {
    const created = await page.request.post(DOCS_URL, {
      headers,
      data: {
        name,
        content: `# ${name}\n\n## 差旅报销\n\n${keyword} 差旅报销需在出差结束后七日内提交发票。\n`
      }
    });
    const createdBody = await created.json();
    expect(createdBody.code).toBe(1000);
    pk = String(createdBody.data?.pk ?? "");
    expect(pk).toBeTruthy();

    // 检索测试台：与问答链路同源（返回命中块 path / score / preview）
    const hit = await page.request.post(`${DOCS_URL}/test-retrieve`, {
      headers,
      data: { question: `${keyword} 差旅报销何时提交发票` }
    });
    const hitBody = await hit.json();
    expect(hitBody.code).toBe(1000);
    const results = hitBody.data?.results ?? [];
    expect(results.length).toBeGreaterThan(0);
    expect(String(results[0].path)).toContain(name);
    expect(String(results[0].preview)).toContain("七日内提交");

    // 停用：移除分块，退出问答检索
    const toggled = await page.request.post(`${DOCS_URL}/batch-toggle`, {
      headers,
      data: { pks: [pk], is_active: false }
    });
    expect((await toggled.json()).code).toBe(1000);

    const afterDisable = await page.request.post(`${DOCS_URL}/test-retrieve`, {
      headers,
      data: { question: `${keyword} 差旅报销何时提交发票` }
    });
    const afterBody = await afterDisable.json();
    expect(afterBody.code).toBe(1000);
    const afterResults = (afterBody.data?.results ?? []) as Array<{
      path?: string;
    }>;
    const paths = afterResults.map(item => String(item.path));
    expect(paths.some(path => path.includes(name))).toBe(false);
  } finally {
    if (pk) {
      await page.request.delete(`${DOCS_URL}/${pk}`, { headers });
    }
  }
});
