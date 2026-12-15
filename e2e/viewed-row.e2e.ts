import { expect, test, type Locator, type Page } from "@playwright/test";

import { login, openMenuPath, waitForLoadingMaskGone } from "./helpers";

/**
 * 表格已读行 E2E（RePlusPage 的 viewedRow 开关，系统消息页已开启）：
 * 未读行无 is-viewed → 打开「详情」后行挂 is-viewed（弱化样式）→ 刷新后保持
 * （local 存储按接口路径隔离）→ 自清理删除测试数据。
 *
 * 定位纪律：行内按钮顺序为 编辑/删除/详情（详情为 icon-only），按钮需行 hover 后可见；
 * 建行段与 notice-crud 对齐（级别选择是用户选择器就绪的前置等待，勿省）。
 */

/** 弹窗内选下拉项：展开失败时重试点击，直到选项真正可见（全量并发下偶发点击落空） */
async function pickSelectOption(page: Page, select: Locator, label: string) {
  const option = page
    .locator(".el-select-dropdown__item")
    .filter({ hasText: label })
    .locator("visible=true")
    .first();
  await expect(async () => {
    if (!(await option.isVisible().catch(() => false))) {
      await select.click();
    }
    await expect(option).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  await option.click();
}
test("表格已读行：打开详情后行挂 is-viewed 且刷新保持", async ({ page }) => {
  test.slow();
  const title = `E2E已读-${Date.now()}`;
  await login(page);
  await openMenuPath(
    page,
    ["系统管理", "平台配置", "通知公告"],
    "/system/notice/index"
  );

  const table = page.locator(".el-table").first();
  await expect(table).toBeVisible({ timeout: 15_000 });
  // 首屏列表刷新时挂 el-loading 遮罩，遮罩覆盖「新增」入口会吞掉点击
  // （高负载 / webkit 下更久）；等遮罩退场再操作，不用固定延时
  await waitForLoadingMaskGone(page);

  // 建一条测试数据（通知类型默认「用户通知」必须选择用户）
  await page.getByRole("button", { name: "新增" }).first().click();
  // 只盯「创建公告」弹窗：选择器弹层也是 dialog，数所有 dialog 会让残留节点误判
  const dialog = page
    .locator(".el-dialog:visible")
    .filter({ has: page.getByPlaceholder("请输入标题") })
    .first();
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  await dialog.getByPlaceholder("请输入标题").first().fill(title);
  // 通知级别（notice_level 字典下发）：按表单项标签定位，避免表单字段顺序变化
  // 使 .el-select.first() 落到其它下拉；展开/选项加载偶发慢时由 helper 重试
  const levelSelect = dialog
    .locator(".el-form-item")
    .filter({ hasText: "通知级别" })
    .first()
    .locator(".el-select")
    .first();
  await expect(levelSelect).toBeVisible();
  await pickSelectOption(page, levelSelect, "普遍通知");
  // 通知类型保持默认「用户通知」时必须选择用户：api-search-user 表格弹层
  // 定位纪律：按表单项标签取「用户」下拉——表单尾部新增「正文格式」下拉后，
  // `.el-select` 的 last() 会落到正文格式上，用户弹层永远不出现（勿用序号定位）。
  // 点击必须落在 `.el-select` 外壳：内部 input 会被占位层拦截指针事件。
  const userSelect = dialog
    .locator(".el-form-item")
    .filter({ hasText: "用户:" })
    .first()
    .locator(".el-select")
    .first();
  await expect(userSelect).toBeVisible();
  await userSelect.click();
  const pickerTable = page.locator(".el-table").last();
  await pickerTable
    .locator(".el-table__row")
    .first()
    .waitFor({ state: "visible", timeout: 15_000 });
  await page
    .locator(".el-loading-mask:visible")
    .first()
    .waitFor({ state: "hidden", timeout: 15_000 })
    .catch(() => undefined);
  const pickerCheckbox = pickerTable
    .locator(".el-table__row")
    .first()
    .locator(".el-checkbox")
    .first();
  await pickerCheckbox.click();
  // 勾选必须真正落库到选择器状态：webkit 上点击可能早于行选择器接线，
  // 未选中时保存会被「用户必填」拦截，弹窗永远不关（历史 flaky 根因）
  await expect(pickerCheckbox.locator("input")).toBeChecked();
  const pickerFooter = page.locator(".search-picker__footer:visible").first();
  await expect(pickerFooter).toContainText(/已选\s*[1-9]\d*\s*项/);
  // 限定选择器底栏：全局「确定」在 webkit 会命中页面搜索区的同名按钮
  await pickerFooter.getByRole("button", { name: "确定" }).click();
  await expect(page.locator(".search-picker-popper:visible")).toHaveCount(0, {
    timeout: 10_000
  });
  const editor = dialog.locator("[contenteditable='true']").first();
  await editor.click();
  await page.keyboard.type("已读行 E2E 正文");
  await dialog
    .getByRole("button", { name: /保存|确定/ })
    .first()
    .click();
  // 等「创建公告」弹窗自身关闭：保存被校验拦截时它不会关，计数所有 dialog 会
  // 把选择器弹层的残留算进来（两种失败都指向同一句，排障分不清）
  await expect(dialog).toBeHidden({ timeout: 15_000 });

  // 未读：新行无 is-viewed
  const row = page.locator(".el-table__row", { hasText: title }).first();
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).not.toHaveClass(/is-viewed/);

  // 打开详情（按可访问名定位；行内按钮顺序变化不影响）→ 关闭弹窗
  // 行内按钮 hover 才可见：先滚进视口并等遮罩退场，再 hover → 等按钮就位 → 点击
  // （webkit 上「行刚可见就 hover/点」会撞 el-loading 遮罩或按钮尚未挂载，
  // 曾表现为点击成功但详情未打开、后续 is-viewed 断言失败）
  await row.scrollIntoViewIfNeeded();
  await waitForLoadingMaskGone(page);
  await row.hover();
  const detailButton = row
    .getByRole("button", { name: /详情|查看|Detail|View/ })
    .first();
  await expect(detailButton).toBeVisible({ timeout: 10_000 });
  await detailButton.click();
  const detailDialog = page.locator(".el-dialog:visible");
  await expect(detailDialog).toBeVisible({ timeout: 10_000 });
  await detailDialog.locator(".el-dialog__headerbtn").first().click();
  await expect(detailDialog).toBeHidden({ timeout: 10_000 });
  // 关闭动画期间遮罩仍可能拦截后续 hover；等它退场再断言已读标记
  await waitForLoadingMaskGone(page);

  // 已读：行挂 is-viewed（操作命中即标记）
  await expect(row).toHaveClass(/is-viewed/, { timeout: 10_000 });

  // 刷新保持：local 存储跨刷新读回（同接口路径作用域）
  await page.reload();
  const rowAfterReload = page
    .locator(".el-table__row", { hasText: title })
    .first();
  await expect(rowAfterReload).toBeVisible({ timeout: 15_000 });
  await expect(rowAfterReload).toHaveClass(/is-viewed/, { timeout: 10_000 });

  // 自清理：删除测试数据（双浏览器共享库下保持幂等）
  // 刷新后列表仍在重新拉取，遮罩未退场时 hover / 点击会被吞
  await waitForLoadingMaskGone(page);
  await rowAfterReload.hover();
  await rowAfterReload.getByRole("button", { name: "删除" }).first().click();
  const confirm = page
    .locator(".el-popconfirm, .el-popper")
    .getByRole("button", { name: "确定" })
    .first();
  await expect(confirm).toBeVisible({ timeout: 10_000 });
  await confirm.click();
  await expect(page.locator(".el-table__row", { hasText: title })).toHaveCount(
    0,
    { timeout: 15_000 }
  );
});
