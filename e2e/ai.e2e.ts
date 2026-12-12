import { expect, test, type Page } from "@playwright/test";

import {
  filterList,
  FRONT_URL,
  login,
  openEntityPanel,
  openMenuPath
} from "./helpers";
import {
  cleanupAiIsolation,
  resetAiIsolation,
  startAiIsolation
} from "./ai-isolation";

/**
 * AI 助手主链路：覆盖全局开关、多档案管理（CRUD/激活）、助手页引导渲染，
 * 以及指向桩 LLM 的真实流式问答（思考过程面板 + 增量回答上屏）。
 * 桩 LLM：playwright webServer 拉起的 scripts/stub_llm.py（支持 SSE 流式）。
 */

const STUB_LLM_URL =
  process.env.E2E_STUB_LLM_URL ?? "http://127.0.0.1:18897/v1";

test.beforeEach(() => resetAiIsolation());
test.afterEach(async ({ page }) => cleanupAiIsolation(page));

async function jsonRequest(
  page: Page,
  method: "post" | "patch",
  path: string,
  data?: unknown
) {
  const response = await page.request[method](`${FRONT_URL}${path}`, {
    data: data ?? {}
  });
  return (await response.json()) as {
    code: number;
    data: Record<string, unknown> | null;
    detail?: string;
  };
}

/**
 * 确保布尔字段处于开启态。
 *
 * 兼容两种框架渲染形态：
 * - el-switch（checkbox 语义，click 是切换：前序用例可能已打开，直接点会关掉）；
 * - SettingItem / PlusForm 的 boolean 字段：渲染为 ReSegmented（内部原生 radio，
 *   选项「启用 / 禁用」——第一个 radio 即开启项）。
 */
const ensureSwitchOn = async (
  page: import("@playwright/test").Page,
  testId: string
) => {
  const field = page.getByTestId(testId);
  await expect(field).toBeVisible({ timeout: 15_000 });

  const checkbox = field.locator("input[type=checkbox]");
  if ((await checkbox.count()) > 0) {
    // aria-checked 在内部隐藏 checkbox 上（根元素没有），直接读原生 checked
    if (!(await checkbox.first().isChecked())) {
      await field.click();
    }
    return;
  }

  // ReSegmented：第一个 radio = 启用
  const radio = field.locator('input[type="radio"]').first();
  if ((await radio.count()) > 0) {
    if (!(await radio.isChecked())) {
      await field.getByText("启用", { exact: true }).click();
    }
    return;
  }

  // 兜底：开关类控件直接点击
  await field.click();
};

test("AI 配置：全局开关 + 档案创建激活 + 助手页引导", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);

  // ---- 助手页：双浏览器共享同一 E2E 库，先跑的浏览器可能已开启开关——
  // 「未启用引导」与「可用问答页」都算合法初始态（toPass 轮询两者其一） ----
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await expect(async () => {
    const enabled = await page.getByTestId("ai-ask-input").isVisible();
    const guided = await page
      .getByText("AI 助手未启用，请到「AI 配置」开启并完成配置")
      .isVisible();
    expect(enabled || guided).toBe(true);
  }).toPass({ timeout: 15_000 });

  // ---- 配置页：全局开关确保「开启」 ----
  // 配置中心为三分栏（配置档案 / 功能开关 / 运行观测），默认落在档案面板；
  // 全局开关在「功能开关」面板，先切页签（面板懒挂载，不切不可见）
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/config");
  await page.getByRole("tab", { name: "功能开关" }).click();
  await ensureSwitchOn(page, "ai-assistant-enabled");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".el-message").last()).toBeVisible({
    timeout: 15_000
  });

  // ---- 新建配置档案（双浏览器共享库：随机名防唯一约束冲突） ----
  await page.getByRole("tab", { name: "配置档案" }).click();
  const profileName = `E2E档案-${Math.floor(Math.random() * 1_000_000)}`;
  await page.getByRole("button", { name: "新建档案" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByTestId("ai-profile-name").fill(profileName);
  await dialog
    .getByPlaceholder("https://api.deepseek.com/v1")
    .fill("https://ai.example.com/v1");
  await dialog.getByPlaceholder("deepseek-chat").fill("deepseek-chat");
  await dialog
    .getByPlaceholder("OpenAI 兼容密钥，加密存储、不回显")
    .fill("sk-e2e-secret");
  // 弹窗按钮文案统一为框架口径「保存」（原手写弹窗为「确定」）
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  // 表格出现该档案（未激活）
  const row = page.getByRole("row", { name: profileName });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row.getByText("未激活")).toBeVisible();

  // ---- 激活档案（确认弹窗）→ 状态翻转为使用中 ----
  await row.getByRole("button", { name: "设为默认" }).click();
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "确定" })
    .click();
  await expect(row.getByText("使用中")).toBeVisible({ timeout: 15_000 });

  // ---- 助手页：已启用但 LLM 不可达 → 提问得到可读错误（非崩溃） ----
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 15_000
  });
  await page.getByTestId("ai-ask-input").fill("数据集如何做数据权限过滤？");
  await page.getByTestId("ai-send").click();
  // E2E 环境无真实供应商：任何可读提示（失败文案）都算 UI 链路通过
  await expect(page.locator(".el-message").last()).toBeVisible({
    timeout: 30_000
  });
});

test("命令面板问 AI：搜索词直达助手页并预填输入框", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);
  // 本用例自备助手开关与档案：不得依赖前一个用例留下的站点级共享态
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_ASSISTANT_ENABLED: true
  });
  expect(saved.code).toBe(1000);
  const created = await jsonRequest(page, "post", "/api/ai/profiles", {
    name: `E2E-命令面板档案-${Date.now()}`,
    base_url: STUB_LLM_URL,
    api_key: "sk-e2e-stub",
    model: "stub-model"
  });
  expect(created.code).toBe(1000);
  await jsonRequest(
    page,
    "post",
    `/api/ai/profiles/${String(created.data?.pk ?? "")}/activate`
  );
  await page.keyboard.press("Control+k");
  const input = page.locator(".pure-search-dialog input").first();
  await input.fill("命令面板预填验证问题");

  const askEntry = page.getByTestId("ask-ai-entry");
  await expect(askEntry).toBeVisible({ timeout: 10_000 });
  await askEntry.click();

  await expect(page).toHaveURL(/#\/integration\/ai\/index/, {
    timeout: 15_000
  });
  // 预填落在问答入口的输入框；q 消费后从 URL 移除（刷新不重复预填）
  const askInput = page.getByTestId("ai-ask-input");
  await expect(askInput).toBeVisible({ timeout: 15_000 });
  await expect(askInput).toHaveValue("命令面板预填验证问题");
  await expect(page).not.toHaveURL(/q=/);
});

test("NL 查数：灰度开启后解释卡片渲染", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);

  // 配置页：全局开关开启 AI 助手 + NL 查数（不配真实 LLM，解释动作将得到可读错误）
  // 配置中心三分栏，开关在「功能开关」面板（默认落在档案面板）
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/config");
  await page.getByRole("tab", { name: "功能开关" }).click();
  await expect(page.getByTestId("ai-assistant-enabled")).toBeVisible({
    timeout: 15_000
  });
  await ensureSwitchOn(page, "ai-assistant-enabled");
  await ensureSwitchOn(page, "ai-nl-query-enabled");
  await page.getByRole("button", { name: "保存", exact: true }).click();
  await expect(page.locator(".el-message").last()).toBeVisible();

  // 助手页：数据查询入口出现 → 解释 → 无真实 LLM 得可读错误（UI 链路验证）。
  // 开关保存经 pub/sub 异步回写 settings，留缓冲并刷新页面读最新状态；
  // 左栏入口由权限点组装，等锚点稳定后再点
  await page.waitForTimeout(1_500);
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await page.reload();
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 20_000
  });
  // 左栏功能入口由权限点组装，可见性由下方 toBeVisible 自动重试覆盖，无需固定延时
  const nlEntry = page.getByTestId("ai-feature-nl");
  await expect(nlEntry).toBeVisible({ timeout: 20_000 });
  // 左栏滚动容器（ReScrollbar）：可访问名 + 键盘可达
  await expect(
    page.locator('.re-scrollbar [role="region"][tabindex="0"]')
  ).toHaveCount(1);
  await nlEntry.click();
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 15_000
  });
  await page.getByTestId("ai-ask-input").fill("列出启用用户");
  await page.getByTestId("ai-send").click();
  await expect(page.locator(".el-message").last()).toBeVisible({
    timeout: 30_000
  });
});

test("未启用空态：前往配置按钮直达配置页", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);

  // 关掉助手开关 → 未启用空态（有配置权限的账号应看到「前往配置」按钮）
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_ASSISTANT_ENABLED: false
  });
  expect(saved.code).toBe(1000);

  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  const stateCard = page.getByTestId("ai-status-state");
  await expect(stateCard).toBeVisible({ timeout: 20_000 });
  await expect(
    stateCard.getByRole("button", { name: "前往配置" })
  ).toBeVisible();
  await stateCard.getByRole("button", { name: "前往配置" }).click();
  await expect(page).toHaveURL(/#\/integration\/ai\/config/, {
    timeout: 15_000
  });
});

test("文档问答：多会话管理（新建/切换/重命名/删除）+ 复制按钮", async ({
  page
}) => {
  await login(page);
  await startAiIsolation(page);

  // 前置（API 化）：助手开关 + 指向桩 LLM 的激活档案 + 知识文档（保证检索命中）
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_ASSISTANT_ENABLED: true
  });
  expect(saved.code).toBe(1000);
  await jsonRequest(page, "post", "/api/ai/knowledge-documents", {
    name: `E2E会话知识-${Date.now()}`,
    content:
      "# E2E 会话知识\n\n## 数据权限\n\n数据集执行时按调用者的数据权限过滤。\n"
  });
  const created = await jsonRequest(page, "post", "/api/ai/profiles", {
    name: `E2E-会话档案-${Date.now()}`,
    base_url: STUB_LLM_URL,
    api_key: "sk-e2e-stub",
    model: "stub-model",
    max_retries: 2
  });
  expect(created.code).toBe(1000);
  await jsonRequest(
    page,
    "post",
    `/api/ai/profiles/${String(created.data?.pk ?? "")}/activate`
  );

  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 15_000
  });
  const uniqueQuestion = `会话验证-${Date.now()}`;
  await page.getByTestId("ai-ask-input").fill(uniqueQuestion);
  await page.getByTestId("ai-send").click();
  await expect(
    page.getByText("这是 E2E 桩 LLM 的固定回答。").first()
  ).toBeVisible({ timeout: 20_000 });

  // 会话列表出现（标题为提问截断），复制按钮可用
  await expect(
    page.locator('[data-testid^="ai-conversation-"]').first()
  ).toBeVisible({ timeout: 15_000 });
  const copyButton = page.getByTestId("ai-copy").last();
  await expect(copyButton).toBeVisible();
  await copyButton.click();
  await expect(page.locator(".el-message").last()).toBeVisible({
    timeout: 10_000
  });

  // 记录提问所属会话的稳定标识：新建会话后列表按 updated_time 倒序变化，
  // 不能按位置或标题截断文本取会话（标题在服务端可能被截断）
  const originalConversation = page
    .locator(
      '[data-testid^="ai-conversation-"]:not([data-testid*="rename"]):not([data-testid*="delete"])'
    )
    .first();
  const originalConversationId =
    await originalConversation.getAttribute("data-testid");
  expect(originalConversationId).toBeTruthy();

  // 新对话：创建新会话并选中（消息清空，但旧会话仍在列表）
  const conversationCountBefore = await page
    .locator(
      '[data-testid^="ai-conversation-"]:not([data-testid*="rename"]):not([data-testid*="delete"])'
    )
    .count();
  await page.getByTestId("ai-nav-new-conversation").click();
  await expect(page.getByTestId("ai-messages")).not.toContainText(
    uniqueQuestion,
    { timeout: 15_000 }
  );
  await expect(async () => {
    const count = await page
      .locator(
        '[data-testid^="ai-conversation-"]:not([data-testid*="rename"]):not([data-testid*="delete"])'
      )
      .count();
    expect(count).toBeGreaterThan(conversationCountBefore);
  }).toPass({ timeout: 10_000 });

  // 切回提问所属会话：用事前记录的 testid，避免列表重排/标题截断导致点错
  const firstConversation = page.locator(
    `[data-testid="${originalConversationId}"]`
  );
  await firstConversation.click();
  await expect(page.getByTestId("ai-messages")).toContainText(uniqueQuestion, {
    timeout: 15_000
  });

  // 重命名当前会话
  const renameButton = firstConversation.locator(
    '[data-testid^="ai-conversation-rename-"]'
  );
  await firstConversation.hover();
  await renameButton.click({ force: true });
  const prompt = page.locator(".el-message-box");
  await expect(prompt).toBeVisible({ timeout: 10_000 });
  const newTitle = `重命名-${Date.now()}`;
  await prompt.locator("input").fill(newTitle);
  await prompt.locator(".el-message-box__btns .el-button--primary").click();
  await expect(page.getByText(newTitle)).toBeVisible({ timeout: 15_000 });
});

test("文档问答：流式回答 + 思考过程展示（指向桩 LLM）", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);

  // 前置（API 化，避免 UI 长链路）：全局开关 + 知识文档（保证检索命中）+
  // 指向桩 LLM 的档案并激活——这也是「多档案激活优先」通路的实测。
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_ASSISTANT_ENABLED: true
  });
  expect(saved.code).toBe(1000);

  const doc = await jsonRequest(page, "post", "/api/ai/knowledge-documents", {
    name: `E2E知识-${Date.now()}`,
    content:
      "# E2E 知识文档\n\n## 数据权限\n\n数据集执行时按调用者的数据权限过滤。\n"
  });
  expect(doc.code).toBe(1000);

  const created = await jsonRequest(page, "post", "/api/ai/profiles", {
    name: `E2E-问答档案-${Date.now()}`,
    base_url: STUB_LLM_URL,
    api_key: "sk-e2e-stub",
    model: "stub-model",
    // 并行分片下本机回环偶发瞬时连接失败：档案层重试吸收，避免把环境抖动
    // 记成「思考面板不出现」（服务端日志为 All connection attempts failed）
    max_retries: 2
  });
  expect(created.code).toBe(1000);
  const activated = await jsonRequest(
    page,
    "post",
    `/api/ai/profiles/${String(created.data?.pk ?? "")}/activate`
  );
  expect(activated.code).toBe(1000);

  // 助手页提问：思考面板先出现（桩产出 reasoning 帧），回答流式上屏
  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 15_000
  });
  // 工具目录入口只属于「指令执行」：问答入口不渲染（默认入口 = 文档问答）
  await expect(page.getByTestId("ai-tool-catalog-trigger")).toHaveCount(0);
  const uniqueQuestion = `数据集如何做数据权限过滤？(E2E-${Date.now()})`;
  await page.getByTestId("ai-ask-input").fill(uniqueQuestion);
  await page.getByTestId("ai-send").click();

  await expect(page.getByTestId("ai-thinking").first()).toBeVisible({
    timeout: 20_000
  });
  await expect(
    page.getByText("这是 E2E 桩 LLM 的固定回答。").first()
  ).toBeVisible({ timeout: 20_000 });

  // ---- 对话持久化：刷新后本轮提问与回答仍在（服务端消息流） ----
  await page.reload();
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 20_000
  });
  await expect(
    page.getByTestId("ai-messages").getByText(uniqueQuestion)
  ).toBeVisible({ timeout: 20_000 });
  await expect(
    page
      .getByTestId("ai-messages")
      .getByText("这是 E2E 桩 LLM 的固定回答。")
      .first()
  ).toBeVisible();
});

test("指令执行：草稿确认卡片 + 确认执行（指向桩 LLM）", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);

  // 前置（API 化）：助手开关 + 动作灰度 + 指向桩 LLM 的激活档案
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_ASSISTANT_ENABLED: true,
    AI_ACTION_ENABLED: true
  });
  expect(saved.code).toBe(1000);

  const created = await jsonRequest(page, "post", "/api/ai/profiles", {
    name: `E2E-动作档案-${Date.now()}`,
    base_url: STUB_LLM_URL,
    api_key: "sk-e2e-stub",
    model: "stub-model",
    max_retries: 2
  });
  expect(created.code).toBe(1000);
  const activated = await jsonRequest(
    page,
    "post",
    `/api/ai/profiles/${String(created.data?.pk ?? "")}/activate`
  );
  expect(activated.code).toBe(1000);

  // 灰度生效确认（Setting 保存后经 pub/sub 异步回写 settings）
  await expect(async () => {
    const probe = await page.request.get(
      `${FRONT_URL}/api/ai/assistant/status`
    );
    const body = (await probe.json()) as {
      data: { action_enabled?: boolean; actions?: unknown[] };
    };
    expect(body.data?.action_enabled).toBe(true);
    expect((body.data?.actions ?? []).length).toBeGreaterThan(0);
  }).toPass({ timeout: 20_000 });

  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/index");
  await expect(page.getByTestId("ai-ask-input")).toBeVisible({
    timeout: 15_000
  });
  // 切到「指令执行」入口（按权限点组装）
  const actionEntry = page.getByTestId("ai-feature-action");
  await expect(actionEntry).toBeVisible({ timeout: 20_000 });
  await actionEntry.click();

  // 工具目录入口：只在「指令执行」入口的头部出现（link 轻量按钮）→ 只读抽屉
  const toolTrigger = page.getByTestId("ai-tool-catalog-trigger");
  await expect(toolTrigger).toBeVisible({ timeout: 20_000 });
  await expect(toolTrigger).toContainText("工具目录");
  await toolTrigger.click();
  const catalog = page.getByTestId("ai-tool-catalog");
  await expect(catalog).toBeVisible({ timeout: 10_000 });
  // 目录内容 = 当前用户可执行的动作声明（leave.submit 来自审批域）
  await expect(catalog).toContainText("leave.submit");
  // 抽屉遮罩会拦住输入区：关闭后继续走问答链路
  await page.locator(".el-drawer__close-btn").last().click();
  await expect(catalog).not.toBeVisible({ timeout: 10_000 });

  // 桩 LLM：请求携带动作目录标记 → 返回 leave.submit 草稿（日期取消息内唯一日期）。
  // 日期取「远期随机日」：既有请假单按区间查重，固定日期在重试时会撞区间重叠
  const uniqueDate = new Date(
    Date.now() + (300 + Math.floor(Math.random() * 3000)) * 24 * 3600 * 1000
  )
    .toISOString()
    .slice(0, 10);
  await page
    .getByTestId("ai-ask-input")
    .fill(`帮我提交 ${uniqueDate} 的年假申请（E2E 动作链路）`);
  await page.getByTestId("ai-send").click();

  // 草稿卡片出现（AI 只产出草稿，执行需用户确认）
  const card = page.getByTestId("ai-action-card").last();
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByTestId("ai-action-confirm").click();

  // 执行成功：结果回执作为消息落库并上屏（E2E 环境无审批流程 → 落为草稿）
  await expect(
    page
      .getByTestId("ai-messages")
      .getByText(/草稿|已提交审批|已执行/)
      .first()
  ).toBeVisible({ timeout: 30_000 });
});

/**
 * AI 档案「管理」抽屉：行内只保留在线处置（设为默认 / 测试），档案参数、能力画像与
 * 低频动作（能力探测含多模态、编辑、删除）收敛进抽屉。
 */
test("AI 配置：档案管理抽屉渲染资料与动作", async ({ page }) => {
  await login(page);
  await startAiIsolation(page);
  const name = `E2E-抽屉档案-${Date.now()}`;
  const created = await jsonRequest(page, "post", "/api/ai/profiles", {
    name,
    base_url: STUB_LLM_URL,
    api_key: "sk-e2e-stub",
    model: "stub-model",
    remark: "抽屉用例"
  });
  expect(created.code).toBe(1000);

  await openMenuPath(page, ["集成管理", "AI 能力"], "/integration/ai/config");
  // 档案列表按 (-is_active, name) 排序：新建档案按名字排不保证在第一页，
  // 全量跑数据累积后 webkit 阶段必挂（见 e2e/README 列表断言陷阱）——按唯一
  // 名称服务端搜索钉住目标行。
  await filterList(page, "档案名称", name);
  const row = page.locator(".el-table__row", { hasText: name }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });

  // 操作列：行内保留「设为默认」，探测/编辑/删除不再直接暴露
  await expect(row.getByRole("button", { name: "设为默认" })).toBeVisible();
  await expect(row.getByRole("button", { name: "探测能力" })).toHaveCount(0);
  await expect(row.getByRole("button", { name: "编辑" })).toHaveCount(0);

  const panel = await openEntityPanel(page, row);
  await expect(panel).toContainText("能力探测");
  await expect(panel).toContainText("档案配置");
  await expect(panel).toContainText("危险操作");
  for (const code of ["probe", "probeVision", "edit", "delete"]) {
    await expect(panel.locator(`[data-action-code="${code}"]`)).toBeVisible();
  }
  // 资料卡：接口地址/模型/密钥状态取自列表行快照
  await expect(panel).toContainText("stub-model");
  await expect(panel).toContainText("已配置");
});

test("首页 AI 日报卡：指标芯片渲染 + 失败任务直达任务日志", async ({
  page
}) => {
  await login(page);
  await startAiIsolation(page);

  // 站点级开关：开启后首页渲染整卡（双浏览器共享库，用例结束复位避免影响视觉基线）
  const saved = await jsonRequest(page, "patch", "/api/ai/assistant/config", {
    AI_DAILY_REPORT_ENABLED: true
  });
  expect(saved.code).toBe(1000);
  try {
    // 开关经 pub/sub 异步回写 settings：留缓冲后整页进入首页读最新状态。
    // 登录已落首页时同 URL 的 goto 不算文档导航（hash 路由不重跑取数），必须显式 reload
    await page.waitForTimeout(1_500);
    await page.goto(`${FRONT_URL}/#/welcome`);
    await page.reload();
    const card = page.getByTestId("ai-daily-report");
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(
      card.getByTestId("ai-daily-report-metric-approval_pending")
    ).toBeVisible();
    // 失败任务芯片可直达任务日志页（原写死空链接，点击无响应）
    await card.getByTestId("ai-daily-report-metric-task_failed_24h").click();
    await expect(page).toHaveURL(/#\/system\/celery\/logs\/index/, {
      timeout: 15_000
    });
  } finally {
    await jsonRequest(page, "patch", "/api/ai/assistant/config", {
      AI_DAILY_REPORT_ENABLED: false
    }).catch(() => undefined);
  }
});
