import { expect, test, type Page } from "@playwright/test";

import {
  ADMIN,
  BACKEND_URL,
  FRONT_URL,
  getAccessToken,
  login,
  waitForAppShell,
  waitForLoadingMaskGone
} from "./helpers";
import { formatViolations, scanBlockingViolations } from "./a11y-helpers";
import { enableDark } from "./a11y-theme";
import {
  openPageReady,
  waitForContentSettled,
  waitForNetworkQuiet
} from "./page-ready";

/**
 * 深层交互 a11y 巡检：覆盖「首屏 + 首个新建弹层」扫不到的面。
 *
 * `a11y-pages.e2e.ts` 的三档只到「页面直开」与「打开首个新建弹层」；
 * 实际还有三类面在首屏不存在、必须再走一步交互：
 * 1. **设置页签**：`settings-shell` 的页签是 `v-show` 切换，直开只渲染默认页签；
 * 2. **二次弹层 / 展开区**：如 api-app 的「添加授权」后才渲染的授权行编辑器；
 * 3. **数据驱动控件**：如表单数据页选定表单后才出现的字段筛选控件。
 *
 * 逐面收集违规、最后一次性汇总断言（与 pages 档同口径），违规即失败；
 * `E2E_A11Y_STRICT=0` 降级为报告模式。定向排查用 `E2E_A11Y_DEEP_PATH=<路径片段>`。
 *
 * 亮 / 暗两档共用同一套扫描面与选择器，只在扫描前是否切 `html.dark` 上分叉
 * （就绪信号见 `a11y-theme.ts` 的 `enableDark`，与 pages 暗色档同源）。
 *
 * 入口：
 * - 亮色：`node scripts/e2e-run.mjs a11y:deep`（E2E_A11Y_DEEP=1）
 * - 暗色：`node scripts/e2e-run.mjs a11y:deep:dark`（E2E_A11Y_DEEP_DARK=1）
 */

const ENABLED = process.env.E2E_A11Y_DEEP === "1";
const DARK_ENABLED = process.env.E2E_A11Y_DEEP_DARK === "1";
const STRICT = process.env.E2E_A11Y_STRICT !== "0";
const PATH_FILTER = process.env.E2E_A11Y_DEEP_PATH?.trim() ?? "";

/**
 * 扫描档：`dark` 决定扫描前是否切暗色，`tag` 只用于日志前缀
 * （亮 / 暗两档日志混在同一份输出里时据此区分）。
 */
type Theme = { dark: boolean; tag: string };
const LIGHT: Theme = { dark: false, tag: "a11y-deep" };
const DARK: Theme = { dark: true, tag: "a11y-deep-dark" };

const CREATE_BUTTON_LABEL = /^(新增|新建|添加|创建)/;

type MenuRow = {
  path?: string;
  menu_type?: number | { value?: number };
  is_active?: boolean;
};

function isPageMenu(menu: MenuRow): boolean {
  const type =
    typeof menu.menu_type === "object" ? menu.menu_type?.value : menu.menu_type;
  const path = String(menu.path ?? "");
  return (
    type === 1 &&
    menu.is_active !== false &&
    path.startsWith("/") &&
    !path.startsWith("//")
  );
}

/** 登录并取全部启用页面路由（可按路径前缀收窄，再叠加调试过滤） */
async function collectPagePaths(page: Page, prefix = ""): Promise<string[]> {
  await login(page, ADMIN);
  await waitForAppShell(page);
  const token = await getAccessToken(page);
  const response = await page.request.get(
    `${BACKEND_URL}/api/system/menu?page=1&size=2000`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        "User-Agent": "e2e-test"
      }
    }
  );
  expect(response.ok()).toBeTruthy();
  const payload = (await response.json()) as {
    data?: { results?: MenuRow[] };
  };
  const rows = payload.data?.results ?? [];
  const paths = [
    ...new Set(
      rows
        .filter(isPageMenu)
        .map(menu => String(menu.path))
        .filter(path => path.startsWith(prefix))
    )
  ];
  return PATH_FILTER ? paths.filter(path => path.includes(PATH_FILTER)) : paths;
}

/** 等一轮异步请求与 DOM 变化收敛（页签切换 / 展开区渲染） */
async function waitInteractionSettled(page: Page) {
  await waitForNetworkQuiet(page, { quietMs: 300, capMs: 6_000 });
  await waitForContentSettled(page);
  await waitForLoadingMaskGone(page);
}

/** 违规处置：报告模式只打印；严格模式一次性汇总断言 */
function assertViolations(kind: string, failures: string[]) {
  if (!failures.length) return;
  if (!STRICT) {
    console.log(
      `[${kind}] 深层交互：${failures.length} 面存在阻断级违规（报告模式未阻断；` +
        "去掉 E2E_A11Y_STRICT=0 即恢复硬门禁）\n" +
        failures.join("\n\n")
    );
    return;
  }
  expect(
    failures,
    `${kind} a11y 深层巡检失败 ${failures.length} 面：\n${failures.join("\n\n")}`
  ).toEqual([]);
}

type ScanResult = {
  label: string;
  violations: Awaited<ReturnType<typeof scanBlockingViolations>>;
};

/** 扫描单面（暗色档先切 `html.dark` 并等根画布变暗，再跑 axe） */
async function scan(
  page: Page,
  label: string,
  theme: Theme
): Promise<ScanResult> {
  if (theme.dark) await enableDark(page);
  const violations = await scanBlockingViolations(page);
  return { label, violations };
}

/** 逐面直开（整文档重载）+ 暗色档切暗色：交互本身也在暗色下进行 */
async function openSweepPage(page: Page, path: string, theme: Theme) {
  await openPageReady(page, path, { fresh: true });
  if (theme.dark) await enableDark(page);
}

/**
 * 设置页签：逐页点开每个 `[role=tab]` 后扫描。
 *
 * 页签是 `v-show` 切换（同一 DOM 树、只切可见性），因此每次只扫当前可见页签；
 * 点完最后一个页签后不再复位——下一页会整体重新直开。
 */
async function sweepSettingsTabs(
  page: Page,
  theme: Theme
): Promise<ScanResult[]> {
  const paths = await collectPagePaths(page, "/settings/");
  console.log(`[${theme.tag}] 设置页 ${paths.length} 个（逐个页签扫描）`);
  const results: ScanResult[] = [];
  for (const path of paths) {
    await openSweepPage(page, path, theme);
    const tabs = page.locator('.setting-page__nav [role="tab"]');
    const total = await tabs.count();
    if (total <= 1) {
      results.push(await scan(page, `${path}（单页签）`, theme));
      continue;
    }
    for (let index = 0; index < total; index++) {
      const tab = tabs.nth(index);
      const name = (await tab.innerText()).trim() || `#${index + 1}`;
      await tab.click({ timeout: 8_000 }).catch(() => undefined);
      // 页签选中态是切换完成的确定性信号（点击 → router.replace 是异步的）
      await expect(tab).toHaveAttribute("aria-selected", "true", {
        timeout: 8_000
      });
      await waitInteractionSettled(page);
      results.push(await scan(page, `${path} → 页签「${name}」`, theme));
    }
  }
  return results;
}

/**
 * api-app 授权编辑器：打开新建弹层 → 点「添加授权」→ 等授权行渲染后扫描。
 *
 * 只点「新增类」主操作与授权区的添加按钮，不提交、不删除；找不到入口就跳过该面
 * （记入 skipped，不制造假失败）。
 */
async function sweepApiGrantEditor(
  page: Page,
  theme: Theme
): Promise<ScanResult[]> {
  const path = "/integration/api-app/index";
  await openSweepPage(page, path, theme);
  const create = page
    .locator(".main-content")
    .first()
    .getByRole("button", { name: CREATE_BUTTON_LABEL })
    .first();
  if ((await create.count()) === 0) return [];
  await create.click({ timeout: 8_000 });
  const dialog = page.locator(".el-dialog:visible, .el-drawer:visible").first();
  const opened = await dialog
    .waitFor({ state: "visible", timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  if (!opened) return [];
  await waitInteractionSettled(page);
  const add = dialog
    .getByRole("button", { name: /^(添加规则|添加授权|新增授权|添加)$/ })
    .first();
  if ((await add.count()) === 0) return [];
  await add.click({ timeout: 8_000 });
  // 授权行渲染是确定性的完成信号：没等到就说明点击没生效，不能拿旧 DOM 扫描
  await expect(dialog.locator(".grant-item").first()).toBeVisible({
    timeout: 8_000
  });
  await waitInteractionSettled(page);
  const results = [await scan(page, `${path} 新建弹层 → 添加授权后`, theme)];
  await page.keyboard.press("Escape").catch(() => undefined);
  return results;
}

/**
 * 表单数据：用 API 建一张「带可筛选字段」的表单 → 选中它 → 等字段筛选控件渲染后扫描。
 *
 * 为什么不选种子里的示例表单：`示例-入职信息登记` / `示例-设备领用申请` 没有 `filterable`
 * 字段，筛选区根本不渲染，扫到的只是空壳（假绿）。这里按既有 E2E 范式（`dform-data.e2e.ts`）
 * 在跑批内建表单，覆盖 input / number / date / select / switch 五类筛选控件，用完即删。
 */
async function sweepFormDataFilters(
  page: Page,
  theme: Theme
): Promise<ScanResult[]> {
  const path = "/form-collection/data/index";
  const token = await getAccessToken(page);
  const headers = { Authorization: `Bearer ${token}` };
  const suffix = Math.random().toString(36).slice(2, 8);
  const formName = `E2E-a11y筛选-${suffix}`;
  const created = await page.request.post(
    `${FRONT_URL}/api/dataset/dynamic-forms`,
    {
      headers,
      data: {
        name: formName,
        description: "a11y 深层巡检：可筛选字段",
        is_active: true,
        schema: {
          fields: [
            {
              key: "device",
              label: "设备名称",
              type: "input",
              filterable: true
            },
            { key: "count", label: "数量", type: "number", filterable: true },
            {
              key: "expect_date",
              label: "期望日期",
              type: "date",
              filterable: true
            },
            {
              key: "purpose",
              label: "用途",
              type: "select",
              filterable: true,
              options: [
                { label: "办公", value: "office" },
                { label: "研发", value: "rd" }
              ]
            },
            {
              key: "need_bag",
              label: "需要背包",
              type: "switch",
              filterable: true
            }
          ]
        }
      }
    }
  );
  expect(created.ok(), await created.text()).toBeTruthy();
  const formPk = (await created.json()).data.pk as string;
  try {
    await openSweepPage(page, path, theme);
    await page
      .locator('[data-testid="form-data-form-select"] .el-select__wrapper')
      .first()
      .click({ timeout: 8_000 });
    const option = page
      .locator(".el-popper:visible .el-select-dropdown__item")
      .filter({ hasText: formName })
      .first();
    await expect(option).toBeVisible({ timeout: 8_000 });
    await option.click();
    // 筛选区是真的渲染出来了才算扫到（这正是本场景要守的门禁点）
    await expect(page.locator('[data-testid="form-data-filters"]')).toBeVisible(
      { timeout: 10_000 }
    );
    await waitInteractionSettled(page);
    return [await scan(page, `${path} 选定含可筛选字段的表单后`, theme)];
  } finally {
    await page.request
      .delete(`${FRONT_URL}/api/dataset/dynamic-forms/${formPk}`, { headers })
      .catch(() => undefined);
  }
}

/** 通讯录：打开首位成员详情抽屉后扫描（详情面首屏不存在） */
async function sweepDirectoryDetail(
  page: Page,
  theme: Theme
): Promise<ScanResult[]> {
  const path = "/system/directory/index";
  await openSweepPage(page, path, theme);
  const member = page.locator(".main-content button[data-member-pk]").first();
  if ((await member.count()) === 0) return [];
  await member.click({ timeout: 8_000 });
  const drawer = page.locator(".el-drawer:visible").first();
  const opened = await drawer
    .waitFor({ state: "visible", timeout: 8_000 })
    .then(() => true)
    .catch(() => false);
  if (!opened) return [];
  await waitInteractionSettled(page);
  const results = [await scan(page, `${path} 成员详情抽屉`, theme)];
  await page.keyboard.press("Escape").catch(() => undefined);
  return results;
}

/** 逐面巡检并汇总（单面异常不中断整轮） */
async function runScenarios(
  page: Page,
  theme: Theme,
  scenarios: Array<{ name: string; run: () => Promise<ScanResult[]> }>
): Promise<{ failures: string[]; scanned: number }> {
  const failures: string[] = [];
  let scanned = 0;
  for (const scenario of scenarios) {
    try {
      const results = await scenario.run();
      if (!results.length) {
        console.log(`[${theme.tag}] SKIP ${scenario.name}（入口未渲染）`);
        continue;
      }
      for (const result of results) {
        scanned += 1;
        if (result.violations.length) {
          failures.push(
            `${result.label}\n${formatViolations(result.violations)}`
          );
          console.log(`[${theme.tag}] FAIL ${result.label}`);
        } else {
          console.log(`[${theme.tag}] PASS ${result.label}`);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${scenario.name}\n[scan] ${message}`);
      console.log(`[${theme.tag}] FAIL ${scenario.name}: ${message}`);
    }
  }
  return { failures, scanned };
}

/** 单档巡检：跑完四类面后汇总断言（亮 / 暗两档共用） */
async function sweepDeep(page: Page, theme: Theme) {
  test.setTimeout(40 * 60_000);
  const { failures, scanned } = await runScenarios(page, theme, [
    { name: "设置页签", run: () => sweepSettingsTabs(page, theme) },
    { name: "api-app 授权编辑器", run: () => sweepApiGrantEditor(page, theme) },
    { name: "表单数据字段筛选", run: () => sweepFormDataFilters(page, theme) },
    { name: "通讯录成员详情", run: () => sweepDirectoryDetail(page, theme) }
  ]);
  // 一面都没扫到说明入口口径整体失效（种子 / 权限 / 选择器变了）：严格模式显式失败，
  // 避免「全部跳过」被当成通过
  if (scanned === 0) {
    const warning = "本轮未打开任何深层交互面，检查选择器与种子";
    if (STRICT) expect(scanned, warning).toBeGreaterThan(0);
    else console.log(`[${theme.tag}] 告警：${warning}`);
  }
  console.log(`[${theme.tag}] 扫描面 ${scanned} 个`);
  assertViolations(theme.tag, failures);
}

test.describe("深层交互", () => {
  test.skip(
    !ENABLED,
    "深层交互 a11y 巡检需 E2E_A11Y_DEEP=1（node scripts/e2e-run.mjs a11y:deep）"
  );

  test("a11y 深层巡检：页签 / 二次弹层 / 数据驱动控件无 critical/serious 违规", async ({
    page
  }) => {
    await sweepDeep(page, LIGHT);
  });
});

test.describe("深层交互暗色", () => {
  test.skip(
    !DARK_ENABLED,
    "深层交互暗色 a11y 巡检需 E2E_A11Y_DEEP_DARK=1（node scripts/e2e-run.mjs a11y:deep:dark）"
  );

  test("a11y 深层暗色巡检：页签 / 二次弹层 / 数据驱动控件无 critical/serious 违规", async ({
    page
  }) => {
    await sweepDeep(page, DARK);
  });
});
