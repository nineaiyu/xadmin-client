import { expect, test } from "@playwright/test";

import { FRONT_URL, login } from "./helpers";

/**
 * 动态表单全链路 E2E：设计（建表单定义）→ 提交 →（导出）→ 清理。
 *
 * 聚焦「链路端点是否接得上」与导出契约：导出文件是审批链路的终点，固定列必须带
 * 审批状态与提交时的 schema 版本，否则离线归档无法区分待审批 / 已通过 / 驳回。
 * 审批动作本身的多级流转由 approval-* 与 dform-flow 套件覆盖，此处不重复。
 */

const FORMS_URL = `${FRONT_URL}/api/dataset/dynamic-forms`;
const SUBMISSIONS_URL = `${FRONT_URL}/api/dataset/dynamic-form-submissions`;

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("设计 → 提交 → 导出：导出列包含审批状态与 schema 版本", async ({
  page
}) => {
  const stamp = Date.now();
  const formName = `e2e-dform-chain-${stamp}`;

  const createdForm = await (
    await page.request.post(FORMS_URL, {
      data: {
        name: formName,
        description: "e2e full chain",
        schema: {
          fields: [
            { key: "name", label: "姓名", type: "input", required: true },
            { key: "phone", label: "电话", type: "input" }
          ]
        }
      }
    })
  ).json();
  expect(createdForm.code, JSON.stringify(createdForm)).toBe(1000);
  const formPk = createdForm.data.pk as string;

  const createdSubmission = await (
    await page.request.post(SUBMISSIONS_URL, {
      data: { form: formPk, data: { name: "张三", phone: "13800000000" } }
    })
  ).json();
  expect(createdSubmission.code, JSON.stringify(createdSubmission)).toBe(1000);
  const submissionPk = createdSubmission.data.pk as string;

  // 可填报表单（填报页数据源）应包含刚设计的表单
  const available = await (
    await page.request.get(`${SUBMISSIONS_URL}/available-forms`)
  ).json();
  expect(available.code, JSON.stringify(available)).toBe(1000);
  expect(
    (available.data as Array<{ pk: string }>).some(item => item.pk === formPk)
  ).toBeTruthy();

  // 导出 CSV：固定列 = 提交号 / 表单 / 状态 / schema 版本 / 提交人 / 时间
  const exportResp = await page.request.get(
    `${SUBMISSIONS_URL}/export-data?type=csv&form=${formPk}`
  );
  expect(exportResp.ok()).toBeTruthy();
  const csv = await exportResp.text();
  const [header, firstRow] = csv.trim().split(/\r?\n/);
  expect(header).toContain("status)");
  expect(header).toContain("schema_version)");
  expect(header).toContain("form_name)");
  expect(firstRow).toContain(formName);
  expect(firstRow).toContain("张三");

  // 清理：先删提交再删表单（有提交的表单禁止删除）
  await page.request.delete(`${SUBMISSIONS_URL}/${submissionPk}`);
  await page.request.delete(`${FORMS_URL}/${formPk}`);
});
