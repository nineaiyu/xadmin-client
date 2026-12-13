import { expect, test, type Page } from "@playwright/test";

import { BACKEND_URL, FRONT_URL, getAccessToken, login } from "./helpers";

/**
 * MCP 服务端令牌 scope + tools/list/tools/call（真实认证链）。
 *
 * 契约：MCP 端点（POST /api/ai/mcp）走既有 DRF 认证链，PAT 的路径范围同样生效——
 * 范围不含 /api/ai/mcp 的凭证在进入 JSON-RPC 之前即 403；范围覆盖时可 initialize /
 * tools/list / tools/call，且 tools/call 落 AI:action 审计（channel=mcp）。
 *
 * 凭证与档案在用例内自建自删（双浏览器共享种子库，必须幂等）；
 * PAT 创建走接口（明文仅创建响应返回一次）。
 */

const MCP_URL = `${BACKEND_URL}/api/ai/mcp`;
const TOKENS_URL = `${BACKEND_URL}/api/identity/personal-access-tokens`;
const PROFILES_URL = `${BACKEND_URL}/api/ai/profiles`;
const STUB_LLM_URL =
  process.env.E2E_STUB_LLM_URL ?? "http://127.0.0.1:18897/v1";

type ApiBody = { code: number; data?: Record<string, unknown> | null };

/** JSON-RPC 结果的用到字段（其余按 unknown 处理，避免 any 扩散） */
type RpcResult = {
  serverInfo?: { name?: string; version?: string };
  instructions?: string;
  tools?: Array<{ name?: string; inputSchema?: unknown }>;
  isError?: boolean;
  content?: Array<{ text?: string }>;
};

type RpcBody = { result?: RpcResult; error?: { code?: number } } | null;

async function createPat(page: Page, token: string, scopes: string[]) {
  const response = await page.request.post(TOKENS_URL, {
    headers: { Authorization: `Bearer ${token}` },
    data: { name: `e2e-mcp-scope-${Date.now()}-${scopes.length}`, scopes }
  });
  const body = (await response.json()) as ApiBody;
  expect(body.code).toBe(1000);
  const plain = String(body.data?.token ?? "");
  expect(plain.startsWith("pat_")).toBeTruthy();
  return { pk: String(body.data?.pk ?? ""), plain };
}

async function rpc(
  page: Page,
  plainToken: string,
  method: string,
  params?: unknown
) {
  const payload: Record<string, unknown> = { jsonrpc: "2.0", id: 1, method };
  if (params !== undefined) {
    payload.params = params;
  }
  const response = await page.request.post(MCP_URL, {
    data: payload,
    headers: { Authorization: `Pat ${plainToken}` }
  });
  return {
    status: response.status(),
    body: (await response.json().catch(() => null)) as RpcBody
  };
}

test("MCP 令牌 scope：越界 403，覆盖范围可 tools/list + tools/call", async ({
  page
}) => {
  await login(page);
  const jwt = await getAccessToken(page);
  const bearer = { Authorization: `Bearer ${jwt}` };
  const patPks: string[] = [];
  let profilePk = "";

  try {
    // AI 门禁：打开助手与动作灰度，档案指向桩 LLM（tools/list 需要助手已配置）
    const saved = await page.request.patch(
      `${FRONT_URL}/api/ai/assistant/config`,
      {
        headers: bearer,
        data: { AI_ASSISTANT_ENABLED: true, AI_ACTION_ENABLED: true }
      }
    );
    expect(((await saved.json()) as ApiBody).code).toBe(1000);
    const profile = await page.request.post(PROFILES_URL, {
      headers: bearer,
      data: {
        name: `E2E-MCP-scope档案-${Date.now()}`,
        base_url: STUB_LLM_URL,
        api_key: "sk-e2e-stub",
        model: "stub-model",
        is_active: true
      }
    });
    const profileBody = (await profile.json()) as ApiBody;
    expect(profileBody.code).toBe(1000);
    profilePk = String(profileBody.data?.pk ?? "");

    // 1) 范围不含 MCP 路径：403，且不返回 JSON-RPC 结果
    const scopedOut = await createPat(page, jwt, ["/api/identity/user"]);
    patPks.push(scopedOut.pk);
    const denied = await rpc(page, scopedOut.plain, "initialize", {
      protocolVersion: "2025-03-26"
    });
    expect(denied.status).toBe(403);
    expect(denied.body?.result).toBeUndefined();

    // 2) 范围覆盖 MCP 入口与动作路径：initialize / tools/list / tools/call 全链路。
    // tools/call 的内部 dispatch 继承 PAT scope（见 execute_api_action），因此动作
    // 声明的业务路径也必须落在凭证范围内，不能只放行 /api/ai/mcp。
    const scopedIn = await createPat(page, jwt, [
      "/api/ai/mcp",
      "/api/system/monitor/overview"
    ]);
    patPks.push(scopedIn.pk);
    const init = await rpc(page, scopedIn.plain, "initialize", {
      protocolVersion: "2025-03-26"
    });
    expect(init.status).toBe(200);
    expect(init.body?.result?.serverInfo?.name).toBe("xadmin");
    expect(String(init.body?.result?.instructions ?? "")).toContain(
      "/api/ai/mcp"
    );

    const list = await rpc(page, scopedIn.plain, "tools/list", {});
    const tools = list.body?.result?.tools ?? [];
    expect(tools.length).toBeGreaterThan(0);
    expect(tools.every(tool => Boolean(tool.inputSchema))).toBeTruthy();

    const call = await rpc(page, scopedIn.plain, "tools/call", {
      name: "monitor.overview",
      arguments: {}
    });
    expect(call.body?.result?.isError, JSON.stringify(call.body)).toBe(false);
    const content = JSON.parse(
      String(call.body?.result?.content?.[0]?.text ?? "{}")
    );
    expect(content.ok).toBe(true);

    // 3) 调用落审计（module=AI:action，channel=mcp）——报表可按模块筛选到
    const logs = await page.request.get(
      `${BACKEND_URL}/api/audit/logs/operation?module=AI:action`,
      { headers: bearer }
    );
    const logBody = (await logs.json()) as {
      code: number;
      data?:
        { results?: Array<{ changes?: string }> } | Array<{ changes?: string }>;
    };
    expect(logBody.code).toBe(1000);
    const rows = Array.isArray(logBody.data)
      ? logBody.data
      : (logBody.data?.results ?? []);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some(row => String(row.changes ?? "").includes('"mcp"'))).toBe(
      true
    );
  } finally {
    await Promise.all(
      patPks.map(pk =>
        page.request
          .delete(`${TOKENS_URL}/${pk}`, { headers: bearer })
          .catch(() => null)
      )
    );
    if (profilePk) {
      await page.request
        .delete(`${PROFILES_URL}/${profilePk}`, { headers: bearer })
        .catch(() => null);
    }
  }
});
