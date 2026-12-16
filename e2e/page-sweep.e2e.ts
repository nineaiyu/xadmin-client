import { expect, test } from "@playwright/test";

import {
  ADMIN,
  BACKEND_URL,
  FRONT_URL,
  getAccessToken,
  login,
  waitForAppShell,
  waitForLoadingMaskGone
} from "./helpers";
import { waitForVisibleTreeRows } from "./a11y-helpers";

/**
 * 全量页面巡检（人工巡检报告的可重复版本）。
 *
 * 口径：从后端 `system_menu` 取全部启用页面菜单（menu_type=1），用超管身份逐页
 * 直开路由，断言「应用壳 + 内容区根节点渲染 + 无 console error / pageerror」。
 * 与人工巡检的差别：不做空态文案与业务操作核对，只守住「页面能打开且不报错」。
 *
 * 默认不进入任何跑批（full / parallel 均跳过）：逐页直开在 dev 态按需编译，
 * 单轮成本明显高于其它 spec，且属于发布前/大改后的巡检档。
 * 入口：`node scripts/e2e-run.mjs pages`（chromium，重置 E2E 库）。
 */

const SWEEP_ENABLED = process.env.E2E_PAGE_SWEEP === "1";

test.skip(
  !SWEEP_ENABLED,
  "全量页面巡检需 E2E_PAGE_SWEEP=1（node scripts/e2e-run.mjs pages）"
);

type MenuRow = {
  name?: string;
  path?: string;
  menu_type?: number | { value?: number };
  is_active?: boolean;
};

function isPageMenu(menu: MenuRow): boolean {
  const type =
    typeof menu.menu_type === "object" ? menu.menu_type?.value : menu.menu_type;
  const path = String(menu.path ?? "");
  return (
    type === 1 &&
    menu.is_active !== false &&
    path.startsWith("/") &&
    !path.startsWith("//")
  );
}

test("全量页面巡检：所有启用页面可渲染且无控制台错误", async ({ page }) => {
  // 66 页首访按需编译，CI 冷启动 + 串行直开需要可观预算
  test.setTimeout(20 * 60_000);
  await login(page, ADMIN);
  await waitForAppShell(page);
  const token = await getAccessToken(page);
  const menuResponse = await page.request.get(
    `${BACKEND_URL}/api/system/menu?page=1&size=2000`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": "e2e-test"
      }
    }
  );
  expect(menuResponse.ok()).toBeTruthy();
  const payload = (await menuResponse.json()) as {
    data?: { results?: MenuRow[] };
  };
  const rows = payload.data?.results ?? [];
  const pages = [
    ...new Map(
      rows.filter(isPageMenu).map(menu => [menu.path, menu] as const)
    ).values()
  ];
  expect(pages.length).toBeGreaterThan(0);

  const consoleErrors: string[] = [];
  const collectConsole = (message: {
    type: () => string;
    text: () => string;
  }) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  };
  page.on("console", collectConsole);
  page.on("pageerror", error =>
    consoleErrors.push(`pageerror: ${error.message}`)
  );

  const failures: string[] = [];
  const total = pages.length;
  console.log(`[page-sweep] 待巡检页面 ${total} 个`);

  for (const [index, menu] of pages.entries()) {
    const path = String(menu.path);
    const label = `${index + 1}/${total} ${path}`;
    consoleErrors.length = 0;
    try {
      // hash 路由：必须带 `#`，否则浏览器加载的是同一个 index.html（应用仍停在
      // 默认页），`page.url()` 又包含目标路径，旧写法会把首页扫描重复 71 次。
      const hash = `#${path}`;
      const response = await page.goto(`${FRONT_URL}/${hash}`, {
        waitUntil: "domcontentloaded"
      });
      // 同文档 hash 导航不产生网络响应（response 为 null 属正常）；只有真实
      // HTTP 错误才判失败
      if (response && response.status() >= 400) {
        throw new Error(`导航 HTTP ${response.status()}`);
      }
      await waitForAppShell(page);
      if (!page.url().includes(hash)) {
        throw new Error(`路由被重定向到 ${page.url()}`);
      }
      const content = page.locator(".main-content").first();
      await expect(content).toBeVisible({ timeout: 30_000 });
      await expect(content.locator(":scope > *").first()).toBeVisible({
        timeout: 30_000
      });
      // hash 导航不重建文档，networkidle 可能立即返回；再等树行与遮罩退场，
      // 给挂载后的异步请求一个收敛窗口（轮询页面可能永不 idle，超时即继续）
      await waitForVisibleTreeRows(page);
      await waitForLoadingMaskGone(page);
      await page
        .waitForLoadState("networkidle", { timeout: 5_000 })
        .catch(() => undefined);
      if (consoleErrors.length) {
        throw new Error(
          `console error: ${consoleErrors.slice(0, 3).join(" | ")}`
        );
      }
      console.log(`[page-sweep] PASS ${label}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${label}: ${message}`);
      console.log(`[page-sweep] FAIL ${label}: ${message}`);
    }
  }

  expect(
    failures,
    `页面巡检失败 ${failures.length}/${total}：\n${failures.join("\n")}`
  ).toEqual([]);
});
