import { expect, test, type Page } from "@playwright/test";

import {
  ADMIN,
  BACKEND_URL,
  E2E_USER_AGENT,
  FRONT_URL,
  getAccessToken,
  login,
  openList,
  openMenuPath
} from "./helpers";

/**
 * 摘包态 E2E：后端 `PACKAGE_DISABLE` 与前端 `VITE_PACKAGE_DISABLE`
 * 同摘 `open_platform` 后，宿主仍可健康启动 / 登录 / 使用内核页面；被摘包的
 * 菜单、路由快照与 API 全部不可达；模块管理页把对应模块标记为「所属包已摘除」
 * 且开关锁定。
 *
 * 默认整文件 skip，不进入默认 E2E 套件；入口：`pnpm test:e2e:trim`
 * （`scripts/e2e-run.mjs trim` 注入 `E2E_PACKAGE_TRIM=1`、`PACKAGE_DISABLE=open_platform`
 * 与 `VITE_PACKAGE_DISABLE=open_platform`）。
 */

const TRIM_ENABLED = process.env.E2E_PACKAGE_TRIM === "1";

test.skip(
  !TRIM_ENABLED,
  "摘包态 E2E 需 E2E_PACKAGE_TRIM=1（pnpm test:e2e:trim）"
);

type RouteNode = {
  name?: string;
  path?: string;
  title?: string;
  meta?: { title?: string };
  children?: RouteNode[];
};

const REMOVED_PATHS = [
  "/integration/api-app/index",
  "/integration/subscription/index",
  "/integration/delivery/index"
];

const REMOVED_MENU_TITLES = [
  "menus.apiApp",
  "menus.webhookSubscription",
  "menus.webhookDelivery"
];

function flattenRoutes(nodes: RouteNode[]): RouteNode[] {
  const result: RouteNode[] = [];
  for (const node of nodes) {
    result.push(node);
    if (Array.isArray(node.children)) {
      result.push(...flattenRoutes(node.children));
    }
  }
  return result;
}

async function fetchRouteNodes(page: Page): Promise<RouteNode[]> {
  const token = await getAccessToken(page);
  const response = await page.request.get(`${FRONT_URL}/api/system/routes`, {
    headers: {
      Authorization: `Bearer ${token}`,
      "User-Agent": E2E_USER_AGENT
    }
  });
  expect(response.status(), "路由快照接口应返回 200").toBe(200);
  const payload = (await response.json()) as { data?: RouteNode[] };
  return flattenRoutes(payload.data ?? []);
}

test("健康检查与登录正常，宿主应用壳可用", async ({ page }) => {
  const health = await page.request.get(`${BACKEND_URL}/api/common/api/health`);
  expect(health.ok(), `健康检查 HTTP ${health.status()}`).toBeTruthy();
  const healthBody = (await health.json()) as {
    status?: boolean;
    db_status?: boolean;
    redis_status?: boolean;
  };
  expect(healthBody.status, "health.status 应为 true").toBe(true);
  expect(healthBody.db_status, "health.db_status 应为 true").toBe(true);
  expect(healthBody.redis_status, "health.redis_status 应为 true").toBe(true);

  await login(page, ADMIN);
  await expect(
    page.getByRole("menuitem", { name: "系统管理" }).first()
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#main-content").first()).toBeVisible();
});

test("被摘包菜单不出现在侧栏与路由快照中", async ({ page }) => {
  await login(page, ADMIN);
  await expect(
    page.getByRole("menuitem", { name: "系统管理" }).first()
  ).toBeVisible({ timeout: 15_000 });

  const nodes = await fetchRouteNodes(page);
  const paths = nodes.map(node => node.path ?? "");
  expect(paths).toContain("/system/user/index");
  for (const removedPath of REMOVED_PATHS) {
    expect(
      paths.some(path => path === removedPath || path.endsWith(removedPath)),
      `路由快照不应包含 ${removedPath}`
    ).toBe(false);
  }
  const titles = nodes.flatMap(node =>
    [node.title, node.meta?.title].filter(Boolean).map(String)
  );
  for (const removedTitle of REMOVED_MENU_TITLES) {
    expect(
      titles.includes(removedTitle),
      `路由快照不应包含菜单 ${removedTitle}`
    ).toBe(false);
  }
  const names = nodes.map(node => node.name ?? "");
  for (const removedName of [
    "IntegrationApiApp",
    "WebhookSubscription",
    "WebhookDelivery"
  ]) {
    expect(names.includes(removedName), `路由快照不应包含 ${removedName}`).toBe(
      false
    );
  }

  // 展开「集成管理」（AI 模块仍在，目录存在）后确认侧栏没有开放平台入口
  const integrationDir = page
    .locator(".el-sub-menu__title", { hasText: "集成管理" })
    .first();
  if (await integrationDir.isVisible().catch(() => false)) {
    const dirItem = integrationDir.locator(
      "xpath=ancestor::li[contains(@class,'el-sub-menu')][1]"
    );
    const opened = (
      await dirItem.getAttribute("class").catch(() => "")
    )?.includes("is-opened");
    if (!opened) await integrationDir.click();
  }
  for (const removedPath of REMOVED_PATHS) {
    await expect(
      page.locator(`.el-menu a[href="#${removedPath}"]`)
    ).toHaveCount(0);
  }
  await expect(
    page.locator(".el-menu").getByText("应用接入", { exact: true })
  ).toHaveCount(0);
  await expect(
    page.locator(".el-menu").getByText("API 应用", { exact: true })
  ).toHaveCount(0);
});

test("被摘包 API 路由返回 404，内核 API 保持可用", async ({ page }) => {
  await login(page, ADMIN);
  const token = await getAccessToken(page);
  const headers = {
    Authorization: `Bearer ${token}`,
    "User-Agent": E2E_USER_AGENT
  };

  const removedRoutes = [
    { path: "/api/identity/api-applications", module: "open_platform" },
    { path: "/api/identity/open/token", module: "open_platform" },
    { path: "/api/task/webhooks/subscriptions", module: "webhook" }
  ];
  for (const route of removedRoutes) {
    const response = await page.request.get(`${BACKEND_URL}${route.path}`, {
      headers
    });
    expect(response.status(), `${route.path} 应返回 404`).toBe(404);
    const body = (await response.json().catch(() => ({}))) as {
      module?: string;
    };
    expect(body.module, `${route.path} 应由模块网关拦截`).toBe(route.module);
  }

  const users = await page.request.get(`${BACKEND_URL}/api/identity/user`, {
    headers
  });
  expect(users.status(), "内核用户接口应保持可用").toBe(200);
});

test("模块管理页：被摘包模块标记所属包已摘除并锁定开关", async ({ page }) => {
  await login(page, ADMIN);
  const token = await getAccessToken(page);
  const headers = {
    Authorization: `Bearer ${token}`,
    "User-Agent": E2E_USER_AGENT
  };
  const modulesResp = await page.request.get(
    `${FRONT_URL}/api/system/modules`,
    {
      headers
    }
  );
  expect(modulesResp.status(), "模块清单接口应返回 200").toBe(200);
  const modulesBody = (await modulesResp.json()) as {
    data?: {
      modules?: Array<{
        id: string;
        enabled: boolean;
        package_disabled: boolean;
      }>;
    };
  };
  const modules = modulesBody.data?.modules ?? [];
  for (const moduleId of ["open_platform", "webhook"]) {
    const row = modules.find(item => item.id === moduleId);
    expect(row, `模块清单缺少 ${moduleId}`).toBeTruthy();
    expect(row?.package_disabled, `${moduleId} 应标记 package_disabled`).toBe(
      true
    );
    expect(row?.enabled, `${moduleId} 应恒停用`).toBe(false);
  }
  const coreAuth = modules.find(item => item.id === "core_auth");
  expect(coreAuth?.package_disabled, "core_auth 不应被标记摘包").toBe(false);
  expect(coreAuth?.enabled, "core_auth 应保持启用").toBe(true);

  await openMenuPath(page, ["系统管理", "平台配置"], "/system/module/index");
  const table = page.getByTestId("module-table");
  await expect(table).toBeVisible({ timeout: 15_000 });
  for (const moduleId of ["open_platform", "webhook"]) {
    // 按首列模块标识精确匹配行：说明列可能提到其他模块名（如 task_center 说明含 webhook）
    const row = table
      .locator(".el-table__row")
      .filter({
        has: page.locator("td:first-child .cell", {
          hasText: new RegExp(`^${moduleId}$`)
        })
      })
      .first();
    await expect(row, `模块管理表缺少 ${moduleId} 行`).toBeVisible();
    await expect(row.getByTestId("module-package-disabled-tag")).toHaveText(
      "所属包已摘除"
    );
    await expect(row.locator(".el-switch").first()).toHaveClass(/is-disabled/);
  }
});

test("摘包后内核页面可用：用户管理列表加载数据", async ({ page }) => {
  await login(page, ADMIN);
  await openList(page, "/system/user/index");
  const table = page.locator(".el-table").first();
  await expect(table).toBeVisible({ timeout: 15_000 });
  await expect(table.locator(".el-table__row").first()).toBeVisible();
  await expect(page.locator(".el-pagination").first()).toBeVisible();
});
