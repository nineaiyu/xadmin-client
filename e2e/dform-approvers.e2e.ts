import { expect, test, type Page } from "@playwright/test";

import {
  APPROVER,
  BACKEND_URL,
  FRONT_URL,
  getAccessToken,
  login
} from "./helpers";

/**
 * 动态表单 × 发起人自选：提交草稿 / 驳回重提的选人弹窗 E2E。
 *
 * 绑定流程含 select 节点时，草稿「提交」与驳回「重新提交」都必须先选审批人
 * （选择结果作为 node_assignees 随动作透传）；此前仅有后端透传单测，
 * 本用例补齐行级动作 → 选人弹窗 → 二次确认 → 状态回写的 UI 链路。
 */

async function approverToken(page: Page): Promise<string> {
  const browser = page.context().browser();
  if (!browser) throw new Error("无法获取浏览器实例");
  const context = await browser.newContext({ locale: "zh-CN" });
  const approverPage = await context.newPage();
  try {
    await login(approverPage, APPROVER);
    return await getAccessToken(approverPage);
  } finally {
    await context.close();
  }
}

async function findInstance(page: Page, token: string, keyword: string) {
  const response = await page.request.get(
    `${BACKEND_URL}/api/approval/approval-instances?page=1&size=50`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  expect(response.ok(), await response.text()).toBeTruthy();
  const rows = ((await response.json())?.data?.results ?? []) as Array<{
    title?: string;
    pk: string;
  }>;
  return rows.find(item => (item.title ?? "").includes(keyword));
}

/** 选人弹窗内远程搜索 E2E 审批人并选中（候选走填报链路 user-options 端点） */
async function pickApprover(page: Page) {
  const dialog = page.locator(".el-dialog:visible").first();
  const input = dialog.locator("input").first();
  await input.fill(APPROVER.username);
  const option = page
    .locator(".el-select__popper:visible .el-select-dropdown__item")
    .first();
  await expect(option).toBeVisible({ timeout: 15_000 });
  await option.click();
  await page.keyboard.press("Escape");
}

async function confirmMessageBox(page: Page) {
  const box = page.locator(".el-message-box:visible").first();
  await expect(box).toBeVisible({ timeout: 10_000 });
  await box.getByRole("button", { name: "确定" }).click();
}

test("绑定自选流程的填报：提交草稿选人 → 驳回重提选人", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  const token = await getAccessToken(page);
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = Math.random().toString(36).slice(2, 8);
  const formName = `E2E自选-${suffix}`;
  let formPk = "";
  let flowPk = "";

  try {
    // ---- 准备：含自选审批人节点的流程 + 绑定该流程的动态表单 ----
    const flowRes = await page.request.post(
      `${BACKEND_URL}/api/approval/approval-flows`,
      {
        headers,
        data: {
          name: `E2E自选流程-${suffix}`,
          code: `e2e_select_${suffix}`,
          is_active: true,
          form_schema: [],
          nodes: [
            {
              name: "自选审批",
              order: 1,
              approve_type: "OR",
              assignee_type: "select"
            }
          ]
        }
      }
    );
    expect(flowRes.ok(), await flowRes.text()).toBeTruthy();
    flowPk = (await flowRes.json()).data.pk;

    const formRes = await page.request.post(
      `${BACKEND_URL}/api/dataset/dynamic-forms`,
      {
        headers,
        data: {
          name: formName,
          is_active: true,
          approval_flow: flowPk,
          schema: {
            fields: [
              { key: "reason", label: "事项", type: "input", required: true }
            ]
          }
        }
      }
    );
    expect(formRes.ok(), await formRes.text()).toBeTruthy();
    formPk = (await formRes.json()).data.pk;

    // ---- 保存草稿（草稿不走审批，不需要选人）----
    await page.goto(`${FRONT_URL}/#/form-collection/my/index`);
    const card = page
      .getByTestId("fill-form-card")
      .filter({ hasText: formName });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.click();
    const fillDialog = page.locator(".el-dialog:visible").first();
    await expect(fillDialog).toContainText(formName, { timeout: 10_000 });
    await fillDialog.getByLabel("事项").fill("E2E 自选审批人");
    await fillDialog.getByTestId("submission-save-draft").click();
    await expect(fillDialog).toBeHidden({ timeout: 15_000 });

    const row = page
      .getByTestId("my-submission-table")
      .getByRole("row", { name: formName });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row.getByTestId("submission-status-tag")).toHaveText("草稿");

    // ---- 提交草稿：先拦未选，再选人提交 ----
    await row.getByTestId("submission-submit-draft").click();
    let dialog = page.locator(".el-dialog:visible").first();
    await expect(dialog).toContainText("选择审批人", { timeout: 10_000 });
    await dialog
      .getByRole("button", { name: /保存|确定/ })
      .first()
      .click();
    await expect(
      page.locator(".el-message", { hasText: "选择审批人" }).first()
    ).toBeVisible({ timeout: 10_000 });
    await expect(dialog).toBeVisible();
    await pickApprover(page);
    await dialog
      .getByRole("button", { name: /保存|确定/ })
      .first()
      .click();
    await confirmMessageBox(page);
    await expect(row.getByTestId("submission-status-tag")).toHaveText(
      "待审批",
      { timeout: 15_000 }
    );

    // ---- 审批人驳回 → 重新提交再次弹选人框 ----
    const approverAuth = {
      Authorization: `Bearer ${await approverToken(page)}`
    };
    let instance = await findInstance(
      page,
      approverAuth.Authorization.split(" ")[1],
      formName
    );
    expect(instance, "提交草稿应生成流程实例").toBeTruthy();
    const rejectRes = await page.request.post(
      `${BACKEND_URL}/api/approval/approval-instances/${instance!.pk}/reject`,
      { headers: approverAuth, data: { reason: "E2E 材料不齐" } }
    );
    expect(rejectRes.ok(), await rejectRes.text()).toBeTruthy();

    await page.reload();
    const rejectedRow = page
      .getByTestId("my-submission-table")
      .getByRole("row", { name: formName });
    await expect(rejectedRow.getByTestId("submission-status-tag")).toHaveText(
      "已驳回",
      { timeout: 15_000 }
    );

    await rejectedRow.getByTestId("submission-resubmit").click();
    dialog = page.locator(".el-dialog:visible").first();
    await expect(dialog).toContainText("选择审批人", { timeout: 10_000 });
    await pickApprover(page);
    await dialog
      .getByRole("button", { name: /保存|确定/ })
      .first()
      .click();
    await confirmMessageBox(page);
    await expect(rejectedRow.getByTestId("submission-status-tag")).toHaveText(
      "待审批",
      { timeout: 15_000 }
    );

    // ---- 收尾：通过审批关闭实例，避免共享库留下待办 ----
    instance = await findInstance(
      page,
      approverAuth.Authorization.split(" ")[1],
      formName
    );
    if (instance) {
      const approveRes = await page.request.post(
        `${BACKEND_URL}/api/approval/approval-instances/${instance.pk}/approve`,
        { headers: approverAuth, data: { comment: "E2E 同意" } }
      );
      expect(approveRes.ok(), await approveRes.text()).toBeTruthy();
    }
  } finally {
    if (formPk) {
      await page.request
        .delete(`${BACKEND_URL}/api/dataset/dynamic-forms/${formPk}`, {
          headers
        })
        .catch(() => undefined);
    }
    if (flowPk) {
      await page.request
        .delete(`${BACKEND_URL}/api/approval/approval-flows/${flowPk}`, {
          headers
        })
        .catch(() => undefined);
    }
  }
});
