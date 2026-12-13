import { expect, test } from "@playwright/test";

import {
  filterList,
  FRONT_URL,
  getAccessToken,
  login,
  openMenuPath,
  waitForLoadingMaskGone
} from "./helpers";

/**
 * 元数据驱动列表页的代表性冒烟：搜索区（search-fields）、表格列（search-columns）
 * 与新增/编辑弹层（元数据表单）三处全部由后端元数据装配，页面本身不写字段。
 *
 * 选岗位管理作样本：四类筛选（文本/编码/布尔/关联）+ 简单模型，创建成本低；
 * 用例自建唯一数据并在末尾按编码清理（双浏览器共享种子库，必须幂等）。
 */
test("元数据列表页：搜索 / 列渲染 / 新增与编辑弹层", async ({ page }) => {
  await login(page);
  const token = await getAccessToken(page);
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = Date.now();
  const postName = `E2E元数据岗位${suffix}`;
  const renamed = `E2E元数据岗位改${suffix}`;
  const postCode = `e2e_meta_${suffix}`;

  await openMenuPath(page, ["系统管理", "组织与权限"], "/system/post/index");
  const table = page.locator(".el-table").first();
  await expect(table).toBeVisible({ timeout: 20_000 });

  // 一、列渲染：表头文案由 search-columns 元数据 + 词条兜底链装配（缺元数据即空列）
  const tableHeader = table.locator(".el-table__header");
  await expect(
    tableHeader.getByText("岗位名称", { exact: true }).first()
  ).toBeVisible();
  await expect(
    tableHeader.getByText("岗位编码", { exact: true }).first()
  ).toBeVisible();

  // 二、新增：字段与校验由元数据决定，页面未手写任何 el-form-item
  await page.getByRole("button", { name: "新增", exact: true }).first().click();
  const addDialog = page.locator(".el-dialog:visible").first();
  await expect(addDialog).toBeVisible();
  await addDialog
    .locator(".el-form-item")
    .filter({ hasText: "岗位名称" })
    .locator("input")
    .first()
    .fill(postName);
  await addDialog
    .locator(".el-form-item")
    .filter({ hasText: "岗位编码" })
    .locator("input")
    .first()
    .fill(postCode);
  await addDialog.getByRole("button", { name: "保存" }).click();
  await expect(addDialog).not.toBeVisible({ timeout: 15_000 });

  try {
    // 三、搜索：搜索区由 search-fields 装配，按唯一岗位名过滤后定位行
    await filterList(page, "请输入岗位名称", postName);
    await waitForLoadingMaskGone(page);
    const row = page
      .locator(".el-table__row")
      .filter({ hasText: postName })
      .first();
    await expect(row).toBeVisible({ timeout: 15_000 });
    // 列渲染：编码列取到真实接口值（空单元格即渲染器缺面的典型表现）
    await expect(row).toContainText(postCode);

    // 四、编辑：弹层回显行数据，改名保存后旧名不再命中
    await row.getByRole("button", { name: "编辑" }).first().click();
    const editDialog = page.locator(".el-dialog:visible").first();
    await expect(editDialog).toBeVisible();
    const nameInput = editDialog
      .locator(".el-form-item")
      .filter({ hasText: "岗位名称" })
      .locator("input")
      .first();
    await expect(nameInput).toHaveValue(postName);
    await nameInput.fill(renamed);
    await editDialog.getByRole("button", { name: "保存" }).click();
    await expect(editDialog).not.toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator(".el-table__row").filter({ hasText: postName })
    ).toHaveCount(0, { timeout: 15_000 });
  } finally {
    // 清理：按唯一编码回查主键后删除（失败不吞掉断言结果，仅记录）
    const found = await page.request.get(
      `${FRONT_URL}/api/identity/posts?code=${postCode}`,
      { headers }
    );
    const pk = (await found.json())?.data?.results?.[0]?.pk;
    if (pk) {
      await page.request.delete(`${FRONT_URL}/api/identity/posts/${pk}`, {
        headers
      });
    }
  }
});
