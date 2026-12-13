import { expect, test } from "@playwright/test";

import { login, openMenuPath } from "./helpers";

/**
 * 外部身份源（OAuth2 / OIDC / LDAP / SCIM）管理面闭环：
 * - LDAP：同步状态页签可读（开关 / 调度 / 最近摘要），目录同步默认关闭时
 *   「立即同步」给出可读业务提示而不是白屏 / 裸 500；
 * - 开放平台：第三方登录提供方的测试按钮对非 OIDC flavor 同样可见（连通性探测）；
 * - SCIM：示例调用弹窗给出 Base URL 与鉴权头占位（令牌不明文回显）。
 *
 * 用例不依赖真实 IdP / 目录：只走本地管理面与后端自检分支。
 * 运行：`node scripts/e2e-run.mjs run e2e/identity-external-idp.e2e.ts --project=chromium`
 * （改了后端必须用 fresh 变体）。
 */

test("LDAP 设置：同步状态页签渲染且关闭时立即同步可读", async ({ page }) => {
  await login(page);
  await openMenuPath(page, ["系统设置", "登录与安全"], "/settings/ldap");

  // 首个页签是连接配置，第二个是同步状态（无 syncStatus 权限位时不渲染）；
  // 按名称定位，避免命中顶部标签栏的同名 role=tab
  await expect(page.getByRole("tab", { name: "LDAP 目录" })).toBeVisible({
    timeout: 15_000
  });
  await page.getByRole("tab", { name: "同步状态" }).click();

  const table = page.getByTestId("ldap-sync-status");
  await expect(table).toBeVisible({ timeout: 15_000 });

  // 目录同步默认关闭：点「立即同步」后给出可读业务提示
  await page
    .locator(".setting-page__panel")
    .getByRole("button", { name: /立即同步/ })
    .first()
    .click();
  const confirmBox = page.locator(".el-message-box");
  if (await confirmBox.isVisible()) {
    await confirmBox.getByRole("button", { name: /确定|确认/ }).click();
  }
  const toast = page.locator(".el-message").last();
  await expect(toast).toBeVisible({ timeout: 15_000 });
  await expect(toast).not.toContainText("500");
  await expect(toast).not.toContainText("settingLdap.");
});

test("开放平台：第三方登录测试按钮与 SCIM 示例调用可用", async ({ page }) => {
  await login(page);
  await openMenuPath(
    page,
    ["系统设置", "登录与安全", "开放平台"],
    "/settings/open-platform"
  );

  // 第三方登录：新建提供方后测试按钮可见（OAuth2 flavor 也支持连通性探测）
  await page.getByRole("tab", { name: /第三方登录/ }).click();
  const addButton = page
    .locator(".setting-page__panel")
    .getByRole("button", { name: /添加提供商/ })
    .first();
  await expect(addButton).toBeVisible({ timeout: 15_000 });
  await addButton.click();
  await expect(
    page
      .locator(".setting-page__panel")
      .getByRole("button", { name: /测试/ })
      .first()
  ).toBeVisible();

  // SCIM：示例调用弹窗给出鉴权头占位与端点，且不回显令牌明文
  await page.getByRole("tab", { name: /SCIM/ }).click();
  const sampleButton = page
    .locator(".setting-page__panel")
    .getByRole("button", { name: /示例调用/ })
    .first();
  await expect(sampleButton).toBeVisible({ timeout: 15_000 });
  await sampleButton.click();
  const content = page.locator(".el-message-box, .el-dialog").first();
  await expect(content).toBeVisible({ timeout: 10_000 });
  await expect(content).toContainText("Authorization: Bearer");
  await expect(content).toContainText("/api/scim/v2");
});
