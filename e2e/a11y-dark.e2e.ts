import { expect, test } from "@playwright/test";

import { login, openMenuPath } from "./helpers";
import { formatViolations, scanBlockingViolations } from "./a11y-helpers";

/**
 * 暗色模式 a11y 回归门禁。
 *
 * 背景（2026-12-08 专项）：日常基线 `a11y.e2e.ts` 只扫亮色；66 页双扫描发现
 * 34 页存在「亮色达标、暗色翻车」的 color-contrast（主色作文字约 2.9:1）。
 * 修复为语义槽 `--primary-text`（暗色提亮）后，本套件固定覆盖 6 个高频页面，
 * 防止暗色对比度再次回潮；新增扫描面按需补页面即可。
 */
async function openDark(page: import("@playwright/test").Page) {
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(600);
}

test("a11y 暗色：登录页无 critical/serious 违规", async ({ page }) => {
  await page.goto("/#/login");
  await expect(page.getByPlaceholder("账号")).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色登录页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});

test("a11y 暗色：用户管理页（搜索重置/展开链接/表格）无 critical/serious 违规", async ({
  page
}) => {
  await login(page);
  await openMenuPath(page, ["系统管理", "组织与权限"], "/system/user/index");
  await expect(page.locator(".el-table").first()).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色用户管理页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});

test("a11y 暗色：系统设置页（分组页签 + 表单卡）无 critical/serious 违规", async ({
  page
}) => {
  await login(page);
  await openMenuPath(page, ["系统设置", "基础配置"], "/settings/basic");
  await expect(page.locator(".setting-page").first()).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色系统设置页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});

test("a11y 暗色：大屏列表页（状态标签 + 行内动作）无 critical/serious 违规", async ({
  page
}) => {
  await login(page);
  await openMenuPath(page, ["数据分析"], "/analysis/screen/index");
  await expect(page.locator(".el-table").first()).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色大屏列表页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});

test("a11y 暗色：代码生成页（单选/方案下拉）无 critical/serious 违规", async ({
  page
}) => {
  await login(page);
  await openMenuPath(page, ["系统管理", "开发工具"], "/system/codegen/index");
  await expect(page.locator(".el-radio-group").first()).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色代码生成页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});

test("a11y 暗色：首页看板无 critical/serious 违规", async ({ page }) => {
  await login(page);
  await openMenuPath(page, [], "/welcome");
  await expect(page.locator(".app-card").first()).toBeVisible({
    timeout: 15_000
  });
  await openDark(page);
  const violations = await scanBlockingViolations(page);
  expect(
    violations,
    `暗色首页 a11y 违规：\n${formatViolations(violations)}`
  ).toEqual([]);
});
