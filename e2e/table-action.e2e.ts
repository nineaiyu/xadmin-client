import { expect, test, type Page } from "@playwright/test";

import {
  APPROVER,
  BACKEND_URL,
  getAccessToken,
  login,
  openMenuPath
} from "./helpers";
import {
  cleanupApprovalIsolation,
  startApprovalIsolation
} from "./approval-isolation";

test.afterEach(async ({ page }) => cleanupApprovalIsolation(page));

/**
 * 通用操作列（ReTableAction）真实接线守护。它的唯一业务用点是流程定义的
 * 「版本历史」抽屉，此前没有真实浏览器覆盖；单测对下拉与确认框的交互用的是替身，
 * 这里在真实 Element Plus 下钉住两条：
 *
 * 1. 当前版本行只有「当前」标签，历史版本行才出现操作列，「回滚」是危险样式的链接按钮；
 * 2. 点「回滚」先弹确认（带说明输入框），取消不改变版本列表。
 *
 * 流程与第二个版本经 API 预置（配置抽屉的表单交互由 approval-flow.e2e.ts 覆盖），
 * 素材走审批隔离（用例结束清理），全程不真正回滚。
 */

const FLOW_DEF_URL = "/approval/flow/index";

/** 流程定义载荷（建流程与改版共用，只有节点名不同） */
const flowPayload = (code: string, nodeName: string) => ({
  name: `E2E流程-${code}`,
  code,
  form_schema: [],
  nodes: [
    {
      name: nodeName,
      order: 1,
      approve_type: "OR",
      assignee_type: "user",
      assignee_value: APPROVER.username
    }
  ]
});

/** 经 API 建流程并改版一次（留下两个版本），返回流程名 */
async function seedFlowWithTwoVersions(page: Page, token: string) {
  const code = `e2e_table_action_${Date.now()}`;
  const headers = { Authorization: `Bearer ${token}` };
  const created = await page.request.post(
    `${BACKEND_URL}/api/approval/approval-flows`,
    { headers, data: flowPayload(code, "E2E节点") }
  );
  expect(created.ok(), await created.text()).toBeTruthy();
  const flowPk = (await created.json()).data.pk as string;

  const updated = await page.request.put(
    `${BACKEND_URL}/api/approval/approval-flows/${flowPk}`,
    { headers, data: flowPayload(code, "E2E节点改") }
  );
  expect(updated.ok(), await updated.text()).toBeTruthy();
  expect((await updated.json()).code).toBe(1000);
  return `E2E流程-${code}`;
}

test("通用操作列：版本历史里历史版本行显示危险样式的「回滚」，点击先确认、取消不变更", async ({
  page
}) => {
  await login(page);
  await startApprovalIsolation(page);
  const token = await getAccessToken(page);
  const flowName = await seedFlowWithTwoVersions(page, token);

  await openMenuPath(page, ["审批管理", "流程配置"], FLOW_DEF_URL);
  const flowRow = page.locator(".el-table__row", { hasText: flowName }).first();
  await expect(flowRow).toBeVisible({ timeout: 20_000 });
  await flowRow.getByRole("button", { name: "版本历史" }).first().click();

  const drawer = page.locator(".el-drawer:visible").first();
  await expect(drawer).toBeVisible({ timeout: 15_000 });
  const versions = drawer.locator(".el-table__body .el-table__row");
  await expect(versions).toHaveCount(2, { timeout: 15_000 });

  // 当前版本：只有「当前」标签，没有操作列
  await expect(versions.nth(0)).toContainText("当前");
  await expect(versions.nth(0).locator(".re-table-action")).toHaveCount(0);

  // 历史版本：操作列居中，「回滚」是危险样式的链接按钮
  const action = versions.nth(1).locator(".re-table-action");
  await expect(action).toHaveClass(/re-table-action--center/);
  const rollback = action.getByRole("button", { name: "回滚" });
  await expect(rollback).toBeVisible();
  await expect(rollback).toHaveClass(/el-button--danger/);
  await expect(rollback).toHaveClass(/is-link/);

  // 点「回滚」先弹确认；取消后版本列表原样
  await rollback.click();
  const confirmBox = page.locator(".el-message-box:visible").first();
  await expect(confirmBox).toBeVisible();
  await expect(confirmBox).toContainText("确认回滚到 v1？");
  await confirmBox.getByRole("button", { name: "取消" }).click();
  await expect(confirmBox).toBeHidden();

  await expect(versions).toHaveCount(2);
  await expect(rollback).toBeVisible();
});
