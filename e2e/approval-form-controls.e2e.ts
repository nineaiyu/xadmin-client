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
 * 审批流原生表单扩展控件 E2E：日期范围（面板点选）/ 上传（真实文件）/ 选人（远程搜索）。
 *
 * 三种控件此前只有单测覆盖，本用例补齐「UI 交互 → 载荷 → 服务端校验」全链路：
 * 日期面板点选起止日、上传落文件 pk、远程搜索选人；提交后经实例详情回读
 * form_data，断言值形态与后端校验口径一致。
 */

const FLOW_LIST_URL = "/approval/index";

async function createFlow(page: Page, token: string, code: string) {
  const resp = await page.request.post(
    `${BACKEND_URL}/api/approval/approval-flows`,
    {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        name: `E2E控件-${code}`,
        code,
        form_schema: [
          { key: "period", label: "出差区间", type: "daterange" },
          { key: "attachment", label: "证明材料", type: "upload" },
          { key: "owner", label: "负责人", type: "user" }
        ],
        nodes: [
          {
            name: "审批",
            order: 1,
            approve_type: "OR",
            assignee_type: "user",
            assignee_value: APPROVER.username
          }
        ]
      }
    }
  );
  expect(resp.ok(), await resp.text()).toBeTruthy();
  const payload = await resp.json();
  expect(payload.code).toBe(1000);
  return payload.data.pk as string;
}

async function waitInstanceByTitle(page: Page, token: string, title: string) {
  let found: { pk: string } | undefined;
  await expect
    .poll(
      async () => {
        const resp = await page.request.get(
          `${BACKEND_URL}/api/approval/approval-instances`,
          {
            headers: { Authorization: `Bearer ${token}` },
            params: { title, page: 1, size: 20 }
          }
        );
        const payload = await resp.json();
        found = (payload?.data?.results ?? []).find(
          (item: { title?: string }) => item.title === title
        );
        return found?.pk ?? null;
      },
      { timeout: 20_000, intervals: [500, 1000] }
    )
    .not.toBeNull();
  return found as { pk: string };
}

test("流程表单扩展控件：日期范围 / 上传 / 选人提交并回读", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  await startApprovalIsolation(page);
  const token = await getAccessToken(page);
  const stamp = Date.now();
  const code = `e2e_controls_${stamp}`;
  const flowName = `E2E控件-${code}`;
  const title = `E2E控件申请-${stamp}`;
  const flowPk = await createFlow(page, token, code);
  let instancePk = "";

  try {
    await openMenuPath(page, ["审批管理"], FLOW_LIST_URL);
    await page
      .locator(".el-radio-button", { hasText: "流程审批" })
      .first()
      .click();
    await expect(
      page.getByRole("tab", { name: /待我审批/ }).first()
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "发起申请" }).first().click();
    const dialog = page.locator(".el-dialog:visible").first();
    await expect(dialog).toBeVisible({ timeout: 15_000 });

    await dialog.locator(".el-select").first().click();
    await page
      .locator(".el-select__popper:visible .el-select-dropdown__item")
      .filter({ hasText: flowName })
      .first()
      .click();
    await dialog.getByPlaceholder("请输入申请标题").fill(title);

    const formItem = (label: string) =>
      dialog.locator(".el-form-item").filter({ hasText: label }).last();

    // ---- 日期范围：真实面板点选（左面板首日 → 右面板末日）----
    await formItem("出差区间").locator(".el-date-editor").click();
    const rangePanel = page.locator(".el-date-range-picker:visible").first();
    await expect(rangePanel).toBeVisible({ timeout: 10_000 });
    await rangePanel
      .locator(".el-date-range-picker__content.is-left td.available")
      .first()
      .click();
    await rangePanel
      .locator(".el-date-range-picker__content.is-right td.available")
      .last()
      .click();
    await expect(rangePanel).toBeHidden({ timeout: 10_000 });

    // ---- 上传：选择文件后等待真实上传成功（值 = 文件 pk）----
    const filename = `e2e-proof-${stamp}.txt`;
    await formItem("证明材料")
      .locator("input[type='file']")
      .first()
      .setInputFiles({
        name: filename,
        mimeType: "text/plain",
        buffer: Buffer.from("xadmin e2e form control")
      });
    await expect(formItem("证明材料")).toContainText(filename, {
      timeout: 20_000
    });

    // ---- 选人：远程搜索用户名后选择 ----
    const ownerItem = formItem("负责人");
    await ownerItem.locator(".el-select__wrapper").click();
    await ownerItem.locator("input").fill(APPROVER.username);
    await page
      .locator(".el-select__popper:visible .el-select-dropdown__item")
      .filter({ hasText: APPROVER.username })
      .first()
      .click({ timeout: 15_000 });
    await page.keyboard.press("Escape");

    await dialog.getByRole("button", { name: "提交申请" }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });

    // ---- 回读实例详情：三种控件的值形态与后端校验一致 ----
    const instance = await waitInstanceByTitle(page, token, title);
    instancePk = instance.pk;
    const detailResp = await page.request.get(
      `${BACKEND_URL}/api/approval/approval-instances/${instancePk}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const detail = (await detailResp.json()).data as {
      form_data?: Record<string, unknown>;
    };
    const formData = detail.form_data ?? {};
    expect(Array.isArray(formData.period)).toBe(true);
    expect(formData.period).toHaveLength(2);
    expect(formData.attachment).toHaveLength(1);
    expect(String((formData.attachment as unknown[])[0])).toBeTruthy();
    expect(formData.owner).toBe(APPROVER.username);
  } finally {
    if (instancePk) {
      await page.request
        .post(
          `${BACKEND_URL}/api/approval/approval-instances/${instancePk}/cancel`,
          {
            headers: { Authorization: `Bearer ${token}` },
            data: {}
          }
        )
        .catch(() => undefined);
      await page.request
        .delete(
          `${BACKEND_URL}/api/approval/approval-instances/${instancePk}`,
          { headers: { Authorization: `Bearer ${token}` } }
        )
        .catch(() => undefined);
    }
    await page.request
      .delete(`${BACKEND_URL}/api/approval/approval-flows/${flowPk}`, {
        headers: { Authorization: `Bearer ${token}` }
      })
      .catch(() => undefined);
  }
});
