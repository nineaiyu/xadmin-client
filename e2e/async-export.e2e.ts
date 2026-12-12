import { expect, test } from "@playwright/test";
import { statSync } from "node:fs";

import { DOWNLOAD_TIMEOUT, HIGH_LOAD, login, openMenuPath } from "./helpers";

/**
 * 异步导出 + 下载中心全流程（用户管理，export-async action）：
 * 弹层开启「异步导出」→ 提交任务 → 下载中心出现成功记录 → 鉴权下载文件。
 * E2E 环境（CELERY_TASK_ALWAYS_EAGER）下任务同步执行，记录提交后即为成功。
 */

async function openUserManagement(page: import("@playwright/test").Page) {
  await login(page);
  await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
  await expect(page.locator(".el-table").first()).toBeVisible({
    timeout: 15_000
  });
}

function toolbarButton(page: import("@playwright/test").Page, name: string) {
  // 按可访问名定位：工具栏是图标按钮（无文本，hasText 匹配不到），且按钮集合
  // 会随功能演进（高级筛选/视图等），序号定位会错点
  return page
    .getByTestId("table-bar-buttons")
    .getByRole("button", { name, exact: true });
}

test("异步导出：提交任务并在下载中心出现记录可下载", async ({ page }) => {
  // 高负载档放宽用例超时：下载等待已放宽到 DOWNLOAD_TIMEOUT（见 helpers.ts 说明）
  if (HIGH_LOAD) test.slow();
  await openUserManagement(page);

  await toolbarButton(page, "导出").click();
  const dialog = page.locator(".el-dialog", { hasText: "导出" }).first();
  await expect(dialog).toBeVisible();

  // 打开「异步导出」开关（PlusForm 的 switch 控件）
  await dialog.locator(".el-switch").first().click();
  await dialog
    .getByRole("button", { name: /保存|确定/ })
    .first()
    .click();

  // 提交成功提示（eager 环境任务同步完成）
  await expect(
    page.locator(".el-message", { hasText: "导出任务已提交" }).first()
  ).toBeVisible({ timeout: 15_000 });
  await expect(dialog).not.toBeVisible({ timeout: 15_000 });

  // 下载中心：记录存在且状态为成功（导出文件名为 <model_name>_<时间戳>，用户模型即 userinfo_）
  await openMenuPath(page, ["系统管理", "平台配置"], "/system/export/index");
  const row = page.locator(".el-table__row", { hasText: "userinfo_" }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toContainText("成功");

  // 鉴权下载：走 download action 而非 /media/ 直出
  const downloadPromise = page.waitForEvent("download", {
    timeout: DOWNLOAD_TIMEOUT
  });
  await row.getByRole("button", { name: "下载" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  expect(statSync(filePath as string).size).toBeGreaterThan(100);
});
