import { expect, test, type Page } from "@playwright/test";
import {
  captureSiteConfig,
  login,
  restoreSiteConfig,
  type SiteConfigSnapshot
} from "./helpers";

/**
 * 表格工具栏交互守护（RePlusPage 所有列表页共用）：列设置弹层的显隐 / 固定 /
 * 重置、密度下拉，以及工具栏接线无 Vue 运行期告警。
 *
 * 单测（RePureTableBar/__tests__）对气泡与下拉用的是替身，这里补真实 Element Plus
 * 的接线：触发图标经通用图标组件包了一层，弹层 / 下拉的开合依赖 EP 把属性与监听
 * 合并到触发器上——出错时页面照常渲染、只在控制台留告警，所以必须断言噪音。
 *
 * 表格偏好写入服务端站点配置（WEB_SITE_CONFIG.TablePrefs，双浏览器共享同一库）：
 * 用例开头归一、结束还原，afterEach 兜底写回快照。拖拽排序不在此覆盖
 * （原生拖拽手势在双浏览器下不稳定），由单测模拟拖拽结束事件守护。
 *
 * 列序：已存偏好随首帧套用（列序重排只作用于有 label 的列），框架注入的选择列
 * 恒在表头首格——固定到左侧的列不得排到它前面。
 */

const LIST_PATH = "/system/user/index";

test.use({ viewport: { width: 1440, height: 900 } });

/** 当前用例的站点配置快照，用例结束后原样写回 */
let siteConfig: SiteConfigSnapshot | null = null;

test.afterEach(async ({ page }) => {
  await restoreSiteConfig(page, siteConfig);
  siteConfig = null;
});

const table = (page: Page) => page.locator(".re-plus-page .el-table").first();
const header = (page: Page, label: string) =>
  table(page)
    .locator(".el-table__header th")
    .filter({ hasText: label })
    .first();

/** 真实 el-popover 渲染在 body 下，以「列展示」全选框识别当前打开的那个 */
const columnSettingsPanel = (page: Page) =>
  page.locator(".el-popover").filter({ hasText: "列展示" });

const exactText = (text: string) =>
  new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`);

/** 面板中某一行（按勾选框文案精确匹配，避免「名称」命中「用户名称」） */
const columnRow = (page: Page, label: string) =>
  columnSettingsPanel(page)
    .locator(".el-space__item")
    .filter({
      has: page.locator(".el-checkbox__label", { hasText: exactText(label) })
    });

/**
 * 行内勾选框的可见外壳。EP 隐藏了原生 input（getByRole("checkbox") 命中的是
 * 不可见元素，无法点击），点击须落在 label 上；勾选态读外壳的 is-checked 类。
 */
const rowCheckbox = (page: Page, label: string) =>
  columnRow(page, label).locator(".el-checkbox");

/** 表头格序列（断言列序：框架注入的选择列应恒为第一格） */
const headerCells = (page: Page) =>
  table(page).locator(".el-table__header th .cell");

/** 采集 Vue 运行期告警：只看接线类关键字，避免被页面既有告警干扰 */
function collectVueNoise(page: Page) {
  const noise: string[] = [];
  page.on("console", msg => {
    if (!["error", "warning"].includes(msg.type())) return;
    const text = msg.text();
    if (
      /Extraneous non-props attributes|Failed to resolve (directive|component)/.test(
        text
      )
    ) {
      noise.push(text);
    }
  });
  return noise;
}

/** 表格偏好的远端 PATCH（防抖后的那一次）；须在触发保存的操作之前登记 */
const waitForPrefsSync = (page: Page) =>
  page.waitForResponse(
    response =>
      response.request().method() === "PATCH" &&
      response.url().includes("/api/system/configs/WEB_SITE_CONFIG"),
    { timeout: 15_000 }
  );

async function openColumnSettings(page: Page) {
  await page.getByRole("button", { name: "列设置", exact: true }).click();
  await expect(columnSettingsPanel(page)).toBeVisible();
}

/**
 * 打开列表并选取操作对象列与见证列（均为数据列）。
 * 目标列的表头文案不得是其它表头的子串（按文案定位表头 / 面板行）。
 */
async function openListAndPickColumns(page: Page) {
  await page.goto(`/#${LIST_PATH}`);
  await expect(table(page)).toBeVisible({ timeout: 15_000 });
  // 列元数据晚于表格壳渲染：等表头出现且数量稳定后再取文案
  const cells = table(page).locator(".el-table__header th .cell");
  await expect
    .poll(
      async () => (await cells.allInnerTexts()).filter(t => t.trim()).length,
      {
        timeout: 15_000
      }
    )
    .toBeGreaterThanOrEqual(2);
  const labels = (await cells.allInnerTexts())
    .map(text => text.trim())
    .filter(text => text && text !== "操作");
  const target = labels.find((label, index) =>
    labels.every((other, i) => i === index || !other.includes(label))
  );
  const witness = labels.find(label => label !== target);
  if (!target || !witness) {
    throw new Error(`未能从表头选取数据列：${JSON.stringify(labels)}`);
  }
  return { target, witness, panelLabels: labels };
}

/** 进入列表页并把表格偏好归一：密度默认、全部列可见 */
async function prepare(page: Page) {
  const noise = collectVueNoise(page);
  await login(page);
  siteConfig = await captureSiteConfig(page);
  const columns = await openListAndPickColumns(page);

  await page.getByRole("button", { name: "密度", exact: true }).click();
  const menu = page.locator(".el-dropdown-menu:visible");
  await expect(menu).toBeVisible();
  const densitySynced = waitForPrefsSync(page);
  await menu.getByText("默认", { exact: true }).click();
  await densitySynced;

  await openColumnSettings(page);
  const checkAll = columnSettingsPanel(page)
    .locator(".el-checkbox")
    .filter({ hasText: "列展示" });
  if (!(await checkAll.locator("input").isChecked())) {
    const columnsSynced = waitForPrefsSync(page);
    await checkAll.click();
    await columnsSynced;
  }
  return { noise, ...columns };
}

test("列设置：取消勾选的列从表头消失，刷新后仍隐藏，重新勾选后恢复", async ({
  page
}) => {
  const { noise, target, witness, panelLabels } = await prepare(page);
  expect(panelLabels).toContain(target);

  // 取消勾选 → 表头消失，偏好落库
  const checkbox = rowCheckbox(page, target);
  await expect(checkbox).toHaveClass(/is-checked/);
  const hiddenSynced = waitForPrefsSync(page);
  await checkbox.click();
  await hiddenSynced;
  await expect(header(page, target)).toHaveCount(0);
  await expect(header(page, witness)).toBeVisible();

  // 刷新后仍隐藏（先等其它列头出现，排除「列元数据未到」的假阴性）；
  // 已存偏好随首帧套用，框架注入的选择列不得因列序重排离开首格
  await page.reload();
  await expect(header(page, witness)).toBeVisible({ timeout: 15_000 });
  await expect(header(page, target)).toHaveCount(0);
  await expect(table(page).locator(".el-table__header th").first()).toHaveClass(
    /el-table-column--selection/
  );

  // 还原：重新勾选 → 表头回归
  await openColumnSettings(page);
  const restored = rowCheckbox(page, target);
  await expect(restored).not.toHaveClass(/is-checked/);
  const restoreSynced = waitForPrefsSync(page);
  await restored.click();
  await restoreSynced;
  await expect(header(page, target)).toBeVisible();

  expect(noise, "工具栏接线不应产生 Vue 运行期告警").toEqual([]);
});

test("列设置：固定到左侧后表头带左固定类，重置后取消固定；刷新后选择列仍在其前", async ({
  page
}) => {
  const { noise, target } = await prepare(page);

  const pinLeft = columnRow(page, target).locator(
    "svg[aria-label='固定在左边']"
  );
  await pinLeft.click();
  await expect(
    columnRow(page, target).locator("svg[aria-label='取消固定']")
  ).toHaveCount(1);
  await expect(header(page, target)).toHaveClass(/el-table-fixed-column--left/);

  // 重置：清除固定并补发一次偏好保存
  const resetSynced = waitForPrefsSync(page);
  await columnSettingsPanel(page).getByRole("button", { name: "重置" }).click();
  await resetSynced;
  await expect(
    columnRow(page, target).locator("svg[aria-label='取消固定']")
  ).toHaveCount(0);
  await expect(header(page, target)).not.toHaveClass(
    /el-table-fixed-column--left/
  );

  // prepare 已存下列序：刷新后首帧按已存偏好重排，再把列固定到左侧——
  // 固定列与选择列同属左固定区，选择列必须仍排在固定列之前
  await page.reload();
  await expect(header(page, target)).toBeVisible({ timeout: 15_000 });
  await openColumnSettings(page);
  await columnRow(page, target).locator("svg[aria-label='固定在左边']").click();
  await expect(header(page, target)).toHaveClass(/el-table-fixed-column--left/);
  await expect(table(page).locator(".el-table__header th").first()).toHaveClass(
    /el-table-column--selection/
  );
  await expect(headerCells(page).nth(1)).toHaveText(target);

  expect(noise, "工具栏接线不应产生 Vue 运行期告警").toEqual([]);
});

test("密度下拉：切到紧凑后表格为 small 尺寸，切回默认后还原", async ({
  page
}) => {
  const { noise } = await prepare(page);
  const trigger = page.getByRole("button", { name: "密度", exact: true });
  const menu = page.locator(".el-dropdown-menu:visible");

  await trigger.click();
  await expect(menu).toBeVisible();
  const compactSynced = waitForPrefsSync(page);
  await menu.getByText("紧凑", { exact: true }).click();
  await compactSynced;
  await expect(table(page)).toHaveClass(/el-table--small/);

  await trigger.click();
  await expect(menu).toBeVisible();
  const defaultSynced = waitForPrefsSync(page);
  await menu.getByText("默认", { exact: true }).click();
  await defaultSynced;
  await expect(table(page)).toHaveClass(/el-table--default/);
  await expect(table(page)).not.toHaveClass(/el-table--small/);

  expect(noise, "工具栏接线不应产生 Vue 运行期告警").toEqual([]);
});
