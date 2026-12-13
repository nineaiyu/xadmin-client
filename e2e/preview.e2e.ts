import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  BACKEND_URL,
  clickUserAction,
  DP_USER,
  E2E_USER_AGENT,
  FRONT_URL,
  getAccessToken,
  login,
  openList,
  openMenuPath,
  openUserManagement,
  openUserPanel,
  PANEL_ACTION_TIMEOUT,
  PLAIN_USER,
  waitForLoadingMaskGone
} from "./helpers";

/**
 * 权限可视化（三层权限预览 + 数据权限/字段权限试算）E2E 回归。
 *
 * 覆盖计划文档「交互要点」与步骤 5 双角色验证：
 * - 超管：用户预览六分区渲染、API 码关键字过滤、数据权限试算（count/note/样本/SQL）、角色授权预览
 * - 数据权限用户（e2e_dp，规则=仅本人）：预览规则解码文案、试算 count 真实生效（=1）、授权来源诊断
 * - 数据权限配置页：新增弹窗内即时试算面板渲染（数据/字段两个作用域）
 * - 普通用户（e2e_user，无角色）：直打预览/试算接口 401/403
 *
 * 环境注意（种子 scripts/e2e_seed.py）：
 * - e2e_dp 的用户列表仅可见本人 → 预览自己的行即表格首行
 * - 受限账号同样持有完整父链（系统管理 → 组织与权限 → 用户管理）
 * - 超管全量菜单超出默认 720px 视口，需加高 viewport（角色页挂在二级目录）
 * - el-dropdown 存在多个隐藏 popup 实例，选项断言必须按可见过滤
 */
test.use({ viewport: { width: 1280, height: 1080 } });

/** 展开行操作下拉并点击按钮（超出 showNumber 时折叠进「更多」） */
async function clickRowButton(page: Page, row: Locator, buttonText: string) {
  const opCell = row.locator("td").last();
  const direct = opCell.getByRole("button", { name: buttonText });
  if (await direct.count()) {
    await direct.first().click();
    return;
  }
  const dropdownTrigger = opCell.locator(".el-dropdown").first();
  await dropdownTrigger.click();
  // 下拉展开由下方 toBeVisible 自动等待（web-first），无需固定延时
  const item = page
    .locator(".el-dropdown-menu__item")
    .filter({ hasText: buttonText })
    .locator("visible=true")
    .first();
  await expect(item).toBeVisible({ timeout: 10_000 });
  await item.click();
}

/** 超管：进入用户管理页并打开指定用户行的权限预览抽屉 */
async function openUserPreviewAsAdmin(page: Page, username: string) {
  await login(page);
  // 搜索过滤后再定位目标行：xadmin 创建最早，默认 ordering=-created_time +
  // pageSize=15 下会被后建账号挤出第一页（详见 helpers.openList）
  await openList(page, "/system/user/index", {
    placeholder: "请输入用户名",
    value: username
  });
  const row = page
    .locator(".el-table__row")
    .filter({ hasText: username })
    .first();
  await expect(row).toBeVisible({ timeout: 10_000 });
  // 行操作收敛进用户抽屉：先开「管理」抽屉，再点抽屉里的「权限预览」
  // 搜索触发的列表刷新可能仍在 el-loading 遮罩内，遮罩会吞掉行内按钮点击
  // （webkit 上更久，历史抖动根因之一）——等遮罩退场再开抽屉
  await waitForLoadingMaskGone(page);
  await clickUserAction(await openUserPanel(page, row), "preview");
  const drawer = page.locator(".el-drawer").filter({ hasText: "用户权限预览" });
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  return drawer;
}

/** e2e_dp：进入用户管理页（侧栏折叠形态由 openUserManagement 兼容），打开本人行的预览抽屉 */
async function openSelfPreviewAsDpUser(page: Page) {
  await login(page, DP_USER);
  await openUserManagement(page);
  const row = page.locator(".el-table__row").first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  // 同超管路径：等列表刷新遮罩退场再点行内「管理」（受限账号首屏数据更慢）
  await waitForLoadingMaskGone(page);
  await clickUserAction(await openUserPanel(page, row), "preview");
  const drawer = page.locator(".el-drawer").filter({ hasText: "用户权限预览" });
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  return drawer;
}

/** 在试算区选择模型并点击试算，返回结果容器 */
async function runTrial(page: Page, drawer: Locator, modelKeyword: string) {
  const trial = drawer
    .locator(".el-collapse-item")
    .filter({ hasText: "数据权限试算" });
  // el-plus select 的 placeholder 渲染为 generic 文本而非 input placeholder 属性，按容器定位；
  // 抽屉分区是异步渲染，稳定等待按高负载档放宽（见 helpers.PANEL_ACTION_TIMEOUT）。
  // 另外抽屉内的表格/面板刷新会挂 el-loading 遮罩，遮罩在时点击会被吞（webkit 更久）
  await waitForLoadingMaskGone(page);
  await trial
    .locator(".el-select")
    .filter({ hasText: "试算模型" })
    .click({ timeout: PANEL_ACTION_TIMEOUT });
  const option = page
    .locator(".el-select-dropdown__item")
    .filter({ hasText: modelKeyword })
    .locator("visible=true")
    .first();
  await expect(option).toBeVisible({ timeout: 10_000 });
  await expect(option).toContainText("有规则");
  await option.click();
  // 试算请求会点亮抽屉内遮罩：等退场再读结果区，避免断言落在上一轮渲染上
  await waitForLoadingMaskGone(page);
  await trial.getByRole("button", { name: "试算", exact: true }).click();
  // 结果区：命中行数 + SQL 只读 textarea
  await expect(trial.locator("textarea").first()).toBeVisible({
    timeout: 15_000
  });
  return trial;
}

test.describe("用户权限预览（超管）", () => {
  test("六分区渲染与超管旁路提示", async ({ page }) => {
    const drawer = await openUserPreviewAsAdmin(page, "xadmin");
    // 分区标题带计数，精确断言避免与 API 码表格描述列撞车
    await expect(drawer.getByText("基本信息", { exact: true })).toBeVisible();
    await expect(drawer.getByText(/可见菜单树（\d+）/)).toBeVisible();
    await expect(drawer.getByText(/API 权限码（\d+）/)).toBeVisible();
    // 菜单树标题翻译后「数据权限」同时存在于树节点与分区头，取首个（分区头）
    await expect(
      drawer.getByText("数据权限", { exact: true }).first()
    ).toBeVisible();
    await expect(drawer.getByText(/字段权限（\d+）/)).toBeVisible();
    await expect(
      drawer.getByText("数据权限试算", { exact: true })
    ).toBeVisible();
    await expect(drawer.getByText("三层权限全部旁路")).toBeVisible();
    // 可见菜单树按词条展示（种子菜单标题存 menus.xxx key，不得原样泄漏）
    const menuSection = drawer
      .locator(".el-collapse-item")
      .filter({ hasText: "可见菜单树" });
    await expect(menuSection).toContainText("系统管理");
    await expect(menuSection).not.toContainText("menus.");
  });

  test("API 权限码关键字过滤", async ({ page }) => {
    const drawer = await openUserPreviewAsAdmin(page, "xadmin");
    const apiSection = drawer
      .locator(".el-collapse-item")
      .filter({ hasText: "API 权限码" });
    const rows = apiSection.locator(".el-table__row");
    await expect(rows.first()).toBeVisible({ timeout: 10_000 });
    const total = await rows.count();
    expect(total).toBeGreaterThan(3);

    await apiSection.getByPlaceholder("输入关键字过滤").fill("preview");
    await expect(apiSection).toContainText("preview:SystemUser");
    await expect(apiSection).toContainText("previewTrial:SystemUser");
    const filtered = await rows.count();
    expect(filtered).toBeGreaterThan(0);
    expect(filtered).toBeLessThan(total);

    await apiSection.getByPlaceholder("输入关键字过滤").fill("");
    await expect(rows).toHaveCount(total);
  });

  test("数据权限试算：count + 超管提示 + 样本 + SQL", async ({ page }) => {
    const drawer = await openUserPreviewAsAdmin(page, "xadmin");
    const trial = await runTrial(page, drawer, "identity.userinfo");
    // 命中行数为正数大字展示
    const hitCount = trial.locator('[data-testid="trial-hit-count"]');
    await expect(hitCount).toBeVisible();
    expect(Number(await hitCount.textContent())).toBeGreaterThan(0);
    // 超管旁路提示
    await expect(trial).toContainText("试算返回全量");
    // 试算增强：命中样本（行标识）与耗时展示
    await expect(trial).toContainText("命中样本");
    await expect(trial).toContainText("耗时");
    // SQL 只读回显（SELECT 语句 + 目标表名）
    const sql = await trial.locator("textarea").first().inputValue();
    expect(sql).toContain("SELECT");
    expect(sql).toContain("userinfo");
  });
});

test.describe("数据权限预览与试算（e2e_dp：仅本人规则真实生效）", () => {
  test("个人授权分组与规则解码文案", async ({ page }) => {
    const drawer = await openSelfPreviewAsDpUser(page);

    // 规则解码：授权名 + 目标用户本人（value.user.id → 目标用户本人(username)）
    await expect(drawer).toContainText("E2E-仅本人用户数据");
    await expect(drawer).toContainText("目标用户本人");
    // 有授权 → 不出现「无任何授权默认不可见」警告
    await expect(drawer).not.toContainText("无任何数据权限授权，默认不可见");
    // 语义注释 alert 渲染（「取最宽生效」口径：祖先链与个人授权同池、结果「或」合并）
    await expect(drawer).toContainText("与个人授权汇入同一授权池");
    await expect(drawer).toContainText("取最宽生效");
  });

  test("试算仅命中本人（count = 1）", async ({ page }) => {
    const drawer = await openSelfPreviewAsDpUser(page);
    const trial = await runTrial(page, drawer, "identity.userinfo");
    const hitCount = trial.locator('[data-testid="trial-hit-count"]');
    await expect(hitCount).toBeVisible();
    expect(Number(await hitCount.textContent())).toBe(1);
    // e2e_dp 无超管旁路 → 不出现全量提示
    await expect(trial).not.toContainText("试算返回全量");
    // 样本行给出命中行的标识（str(user) = 昵称(username)）
    await expect(trial).toContainText("命中样本");
    await expect(trial).toContainText("e2e_dp");
    // 授权来源诊断：列出生效授权（个人授权）——解释 count 从何而来
    await expect(trial).toContainText("生效授权来源");
    await expect(trial).toContainText("个人授权");
  });
});

test.describe("数据权限配置页即时试算", () => {
  test("新增抽屉内渲染规则编辑器与试算面板（数据/字段两个作用域）", async ({
    page
  }) => {
    await login(page);
    await openMenuPath(
      page,
      ["系统管理", "组织与权限", "权限管理"],
      "/system/permission/index"
    );
    // openMenuPath 只保证 hash 切换：webkit 偶发「路由/面包屑已切、内容区仍停在
    // 上一页」（Transition 竞态，非本用例逻辑）。就绪信号取「数据行可见」（表壳
    // 会先渲染出来，只等 .el-table 会把未拉完数据的空态当就绪）；未就绪时硬刷新
    // 一次，让应用直接以目标路由启动；仍不出现再交给下面的断言报错。
    const table = page.locator(".el-table").first();
    const firstRow = table.locator(".el-table__row").first();
    for (let attempt = 0; attempt < 2; attempt++) {
      const ready = await firstRow
        .waitFor({ state: "visible", timeout: 8_000 })
        .then(() => true)
        .catch(() => false);
      if (ready) break;
      await page.reload();
    }
    await expect(table).toBeVisible({ timeout: 15_000 });
    await waitForLoadingMaskGone(page);
    const addButton = page
      .getByRole("button", { name: "新增", exact: true })
      .first();
    await expect(addButton).toBeVisible();
    await expect(addButton).toBeEnabled();
    await addButton.click();
    // 新增与编辑统一走右侧抽屉（旧实现为弹窗嵌套子弹窗）
    const drawer = page
      .locator(".el-drawer:visible")
      .filter({ hasText: "新增" })
      .first();
    await expect(drawer).toBeVisible({ timeout: 20_000 });
    // 规则编辑器：生效说明入口 + 添加规则按钮（空态引导）
    await expect(drawer.getByText("生效说明")).toBeVisible();
    await expect(drawer.getByTestId("rule-add")).toBeVisible();
    // 面板默认展开（折叠时极易被忽略）
    await expect(drawer.getByText("即时试算（未保存的规则）")).toBeVisible({
      timeout: 10_000
    });
    // 两个作用域页签：数据权限（草稿规则）/ 字段权限（生效字段）
    await expect(
      drawer.getByText("数据权限", { exact: true }).first()
    ).toBeVisible();
    await expect(
      drawer.getByText("字段权限", { exact: true }).first()
    ).toBeVisible();
  });
});

test.describe("角色授权预览（超管）", () => {
  test("授权菜单树、字段授权与持有用户表", async ({ page }) => {
    test.slow();
    await login(page);
    // 角色管理页面菜单挂在「系统管理 → 权限管理」二级目录下（种子 menu.json）
    await openMenuPath(
      page,
      ["系统管理", "组织与权限", "权限管理"],
      "/system/role/index"
    );
    const row = page.locator(".el-table__row").first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    await waitForLoadingMaskGone(page);
    await clickRowButton(page, row, "授权预览");

    const drawer = page
      .locator(".el-drawer")
      .filter({ hasText: "角色授权预览" });
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    await expect(drawer.getByText("该角色授权的菜单")).toBeVisible();
    await expect(drawer.getByText(/持有该角色的用户（\d+）/)).toBeVisible();
    // 持有用户表格渲染（行数 = min(total, 20)，种子角色用户数均 <= 20）
    const userRows = drawer.locator(".el-table__row");
    const count = await userRows.count();
    if (count > 0) {
      await expect(userRows.first()).toBeVisible();
    }
    // 未截断时不出现「仅显示前」文案
    await expect(drawer).not.toContainText("仅显示前");
  });
});

test.describe("部门授权预览（超管）", () => {
  test("部门信息、挂载角色与成员采样", async ({ page }) => {
    await login(page);
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/dept/index");
    const row = page.locator(".el-table__row").first();
    await expect(row).toBeVisible({ timeout: 10_000 });
    // 预览入口收敛进行操作「管理」抽屉（与用户管理页同口径）：开抽屉 → 点动作组
    await waitForLoadingMaskGone(page);
    await row.getByRole("button", { name: "管理" }).first().click();
    const panel = page.locator(".el-drawer").filter({ hasText: "管理部门" });
    await expect(panel).toBeVisible({ timeout: 10_000 });
    await panel.locator('[data-action-code="preview"]').click();

    const drawer = page
      .locator(".el-drawer")
      .filter({ hasText: "部门授权预览" });
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    // 四个分区标题渲染
    await expect(drawer).toContainText("部门信息");
    await expect(drawer).toContainText("挂载角色");
    await expect(drawer).toContainText("部门数据权限");
    await expect(drawer).toContainText("直属成员");
    // 口径说明：部门授权作用于部门及其下级成员
    await expect(drawer).toContainText("作用于「该部门及其下级的成员」");
  });
});

test.describe("预览接口鉴权（普通用户）", () => {
  test("匿名 401 / 无码 403 / 试算 403", async ({ page }) => {
    await login(page, PLAIN_USER);
    const token = await getAccessToken(page);
    expect(token).toBeTruthy();
    const anon = await page.request.get(
      `${BACKEND_URL}/api/identity/user/1/preview`,
      {
        headers: { "User-Agent": E2E_USER_AGENT }
      }
    );
    expect(anon.status()).toBe(401);
    const resp = await page.request.get(
      `${BACKEND_URL}/api/identity/user/1/preview`,
      {
        headers: {
          "User-Agent": E2E_USER_AGENT,
          Authorization: `Bearer ${token}`
        }
      }
    );
    expect(resp.status()).toBe(403);
    const trial = await page.request.post(
      `${BACKEND_URL}/api/identity/user/1/preview/trial`,
      {
        headers: {
          "User-Agent": E2E_USER_AGENT,
          Authorization: `Bearer ${token}`
        },
        data: { model: "identity.userinfo" }
      }
    );
    expect(trial.status()).toBe(403);
  });
});

test("岗位维度预览：抽屉渲染（基本信息 + 持有用户采样）", async ({ page }) => {
  await login(page);
  const token = await getAccessToken(page);
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = Date.now();
  const postName = `E2E岗位预览-${suffix}`;

  // 夹具走 API 建岗位（共享库幂等：用例末尾删除，不影响其它 spec 的岗位列表）
  const created = await page.request.post(`${FRONT_URL}/api/identity/posts`, {
    headers,
    data: {
      name: postName,
      code: `e2e_post_preview_${suffix}`,
      is_active: true
    }
  });
  expect(created.ok()).toBeTruthy();
  const pk = (await created.json())?.data?.pk;
  expect(pk).toBeTruthy();

  try {
    await openMenuPath(page, ["系统管理", "组织与权限"], "/system/post/index");
    const row = page
      .locator(".el-table__row")
      .filter({ hasText: postName })
      .first();
    await expect(row).toBeVisible({ timeout: 15_000 });

    // 行操作「预览」→ 抽屉（岗位维度：基本信息 + 持有用户采样，无权限树段）
    await waitForLoadingMaskGone(page);
    await row.getByRole("button", { name: "预览" }).first().click();
    const drawer = page
      .locator(".el-drawer")
      .filter({ hasText: "岗位维度预览" });
    await expect(drawer).toBeVisible({ timeout: 15_000 });
    await expect(drawer.getByText(postName).first()).toBeVisible();
    // 折叠区标题（`/持有该岗位的用户/` 会同时命中上方说明 alert 文案，按角色收敛）
    await expect(
      drawer.getByRole("button", { name: /^持有该岗位的用户（/ })
    ).toBeVisible();
  } finally {
    await page.request.delete(`${FRONT_URL}/api/identity/posts/${pk}`, {
      headers
    });
  }
});
