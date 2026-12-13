import { expect, test } from "@playwright/test";

import { BACKEND_URL, getAccessToken, login, openMenuPath } from "./helpers";
import {
  cleanupResourceIsolation,
  resetResourceIsolation,
  startResourceIsolation
} from "./resource-isolation";

test.beforeEach(() => resetResourceIsolation());
test.afterEach(async ({ page }) => cleanupResourceIsolation(page));

/**
 * 报表投递计划：管理端可见「下次什么时候发、投给谁、渠道是什么」。
 *
 * 素材走 API 直建（数据集 + 报表），浏览器侧只验证列表入口与只读弹层展示；
 * 快照计算（cron / 三档频次 / 非法配置）由 server 集成测试守护。
 */

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function postJson(
  page: Parameters<typeof getAccessToken>[0],
  url: string,
  token: string,
  data: object
) {
  const resp = await page.request.post(url, { headers: auth(token), data });
  const payload = await resp.json();
  expect(
    payload.code,
    `POST ${url} 失败：${JSON.stringify(payload).slice(0, 300)}`
  ).toBe(1000);
  return payload.data as Record<string, string>;
}

test("报表投递计划：下次投递、渠道与收件人数可见", async ({ page }) => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const reportName = `E2E投递计划-${suffix}`;

  await login(page);
  await startResourceIsolation(page);
  const token = await getAccessToken(page);

  const dataset = await postJson(
    page,
    `${BACKEND_URL}/api/dataset/datasets`,
    token,
    {
      name: `E2E投递数据集-${suffix}`,
      bound_model: "identity.userinfo",
      columns: ["username", "is_active"],
      visibility: "shared"
    }
  );
  const report = await postJson(
    page,
    `${BACKEND_URL}/api/dataset/reports`,
    token,
    {
      name: reportName,
      dataset: dataset.pk,
      frequency: "daily",
      send_time: "08:00",
      recipients: ["schedule@example.com"],
      notify_channels: ["email"],
      design: {}
    }
  );

  await openMenuPath(page, ["数据分析"], "/analysis/report/index");
  const row = page.getByRole("row", { name: reportName });
  await expect(row).toBeVisible({ timeout: 15_000 });
  // 操作列默认展示删除/查看/运行/设计，投递计划在「更多」下拉内
  await row.getByRole("button", { name: "更多" }).click();
  await page
    .locator(".el-dropdown-menu__item:visible", { hasText: "投递计划" })
    .first()
    .click();

  const dialog = page.getByTestId("report-schedule");
  await expect(dialog).toBeVisible({ timeout: 15_000 });

  const nextRunCell = dialog
    .locator(".el-descriptions__label", { hasText: "下次投递" })
    .locator("xpath=following-sibling::td[1]");
  await expect(nextRunCell).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);

  const recipientsCell = dialog
    .locator(".el-descriptions__label", { hasText: "收件人数" })
    .locator("xpath=following-sibling::td[1]");
  await expect(recipientsCell).toContainText("1");
  await expect(dialog.getByText("邮件")).toBeVisible();
  await expect(dialog.getByText("每天")).toBeVisible();

  await page.request
    .delete(`${BACKEND_URL}/api/dataset/reports/${report.pk}`, {
      headers: auth(token)
    })
    .catch(() => undefined);
});
