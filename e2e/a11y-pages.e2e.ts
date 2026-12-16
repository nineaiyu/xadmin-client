import { expect, test, type Page } from "@playwright/test";

import {
  ADMIN,
  BACKEND_URL,
  getAccessToken,
  login,
  waitForAppShell,
  waitForLoadingMaskGone
} from "./helpers";
import { formatViolations, scanBlockingViolations } from "./a11y-helpers";
import { enableDark } from "./a11y-theme";
import { openPageReady } from "./page-ready";

/**
 * 全页面 a11y 巡检：把 axe 门禁从「关键页面」（`a11y.e2e.ts`，人工挑的 ~26 个面）
 * 扩到「全部启用页面」，亮色、暗色、交互态三档各自独立开关。
 *
 * 口径与 `page-sweep.e2e.ts` 一致：从后端 `system_menu` 取全部启用页面菜单
 * （menu_type=1），以超管身份逐页直开 → 等内容区渲染 → （暗色档先切 `html.dark`；
 * 交互态档先打开首个「新建类」主操作弹层）→ 跑 `scanBlockingViolations`
 * （wcag2a/wcag2aa，只阻断 critical/serious，豁免表见 `a11y-helpers.ts` 的
 * `ALLOWED_VIOLATIONS`）。逐页收集违规后**一次性汇总断言**，不在第一页失败处中断。
 *
 * 默认不进入任何跑批（full / parallel / a11y 快速档均跳过）：71 页逐页 axe 扫描
 * 成本远高于既有关键页档。入口：
 * - 亮色：`node scripts/e2e-run.mjs a11y:pages`（E2E_A11Y_ALL=1）
 * - 暗色：`node scripts/e2e-run.mjs a11y:pages:dark`（E2E_A11Y_ALL_DARK=1）
 * - 交互态：`node scripts/e2e-run.mjs a11y:pages:interactive`（E2E_A11Y_INTERACTIVE=1）
 * 开关可同时置位（同一次跑批依次扫各档）。
 *
 * 定向排查单页可用 `E2E_A11Y_ALL_PATH=<路径片段>` 收窄扫描面（各档共用，仅本地调试用，
 * 不作为跑批档）。
 */

const LIGHT_ENABLED = process.env.E2E_A11Y_ALL === "1";
const DARK_ENABLED = process.env.E2E_A11Y_ALL_DARK === "1";
const INTERACTIVE_ENABLED = process.env.E2E_A11Y_INTERACTIVE === "1";
const PATH_FILTER = process.env.E2E_A11Y_ALL_PATH?.trim() ?? "";

/**
 * 硬门禁开关。**默认硬门禁**（违规即失败）：
 * 2026-12-15 首轮真扫暴露的存量违规（亮色 30 页 / 暗色 12 页 / 交互态 17 页）
 * 已按「令牌文字档 / 实心档分层 + 组件可访问名」清零并复测通过，此后违规即回归。
 * 需要只看统计、不阻断时置 `E2E_A11Y_STRICT=0`（报告模式）。
 */
const STRICT = process.env.E2E_A11Y_STRICT !== "0";

/** 违规处置：报告模式只打印；严格模式一次性汇总断言 */
function assertViolations(kind: string, failures: string[]) {
  if (!failures.length) return;
  if (!STRICT) {
    console.log(
      `[a11y-pages] ${kind}：${failures.length} 页存在阻断级违规（报告模式未阻断；` +
        "去掉 E2E_A11Y_STRICT=0 即恢复硬门禁）\n" +
        failures.join("\n\n")
    );
    return;
  }
  expect(
    failures,
    `${kind} a11y 巡检失败 ${failures.length} 页：\n${failures.join("\n\n")}`
  ).toEqual([]);
}

type MenuRow = {
  name?: string;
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

/** 登录并从菜单接口取全部启用页面路由（按 path 去重，可选按路径片段收窄） */
async function collectPagePaths(page: Page): Promise<string[]> {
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
    ...new Set(rows.filter(isPageMenu).map(menu => String(menu.path)))
  ];
  const selected = PATH_FILTER
    ? paths.filter(path => path.includes(PATH_FILTER))
    : paths;
  // 枚举为空说明菜单接口口径变了（筛选字段 / 权限），必须显式失败而不是「0 页全绿」
  expect(
    selected.length,
    `页面枚举为空（菜单 ${paths.length} 条，路径过滤 ${JSON.stringify(PATH_FILTER)}）`
  ).toBeGreaterThan(0);
  return selected;
}

/**
 * 逐页扫描并收集违规（单页失败不中断整轮）。
 *
 * @param options.dark 是否在扫描前切暗色
 * @param options.tag  日志前缀（区分亮色 / 暗色两档）
 */
async function sweepPages(
  page: Page,
  options: { dark: boolean; tag: string }
): Promise<string[]> {
  const paths = await collectPagePaths(page);
  const failures: string[] = [];
  console.log(`[${options.tag}] 待扫描页面 ${paths.length} 个`);

  for (const [index, path] of paths.entries()) {
    const label = `${index + 1}/${paths.length} ${path}`;
    try {
      await openPageReady(page, path);
      if (options.dark) await enableDark(page);
      const violations = await scanBlockingViolations(page);
      if (violations.length) {
        failures.push(`${label}\n${formatViolations(violations)}`);
        console.log(
          `[${options.tag}] FAIL ${label}（${violations.length} 条）`
        );
      } else {
        console.log(`[${options.tag}] PASS ${label}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${label}\n[scan] ${message}`);
      console.log(`[${options.tag}] FAIL ${label}: ${message}`);
    }
  }
  return failures;
}

/**
 * 安全的「新建类」主操作按钮文案：只按这四个词开头匹配，绝不点删除 / 提交 / 审批 /
 * 导出这类破坏性或不可逆动作（交互态巡检只做只读打开 + 关闭，不提交任何数据）。
 */
const CREATE_BUTTON_LABEL = /^(新增|新建|添加|创建)/;

/**
 * 打开首个「新建类」主操作弹层（dialog / drawer），返回结果用于统计跳过原因。
 *
 * 只扫内容区（`.main-content`）且跳过表格内按钮：行内动作多为「添加成员」这类依赖
 * 具体数据、且可能直接写库的操作。最多试 3 个候选（首个点击落空 / 无弹层时换下一个），
 * 不遍历全部按钮——避免误触同一工具栏里的其它动作。
 */
async function openCreateOverlay(
  page: Page
): Promise<"opened" | "no-button" | "no-overlay"> {
  const candidates = page
    .locator(".main-content")
    .first()
    .getByRole("button", { name: CREATE_BUTTON_LABEL });
  const total = await candidates.count();
  let clicked = 0;

  for (let index = 0; index < total && clicked < 3; index++) {
    const button = candidates.nth(index);
    if (!(await button.isVisible().catch(() => false))) continue;
    if (!(await button.isEnabled().catch(() => false))) continue;
    if (await button.evaluate(el => Boolean(el.closest(".el-table")))) continue;
    clicked += 1;
    await button.click({ timeout: 8_000 }).catch(() => undefined);
    const overlay = page
      .locator(".el-dialog:visible, .el-drawer:visible")
      .first();
    const opened = await overlay
      .waitFor({ state: "visible", timeout: 8_000 })
      .then(() => true)
      .catch(() => false);
    if (!opened) continue;
    // 弹层内表单 / 元数据字段异步渲染：等请求收敛与 loading 遮罩退场再扫描
    await page
      .waitForLoadState("networkidle", { timeout: 5_000 })
      .catch(() => undefined);
    await waitForLoadingMaskGone(page);
    return "opened";
  }
  return clicked === 0 ? "no-button" : "no-overlay";
}

/** 关闭弹层（Esc 优先，不吃 Esc 的弹层兜底点关闭按钮）；失败不阻塞，下一页直开已复位 */
async function closeOverlay(page: Page) {
  const overlay = page
    .locator(".el-dialog:visible, .el-drawer:visible")
    .first();
  if ((await overlay.count()) === 0) return;
  await page.keyboard.press("Escape").catch(() => undefined);
  const closed = await overlay
    .waitFor({ state: "hidden", timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (closed) return;
  await page
    .locator(".el-dialog__headerbtn:visible, .el-drawer__close-btn:visible")
    .first()
    .click({ timeout: 3_000 })
    .catch(() => undefined);
}

type InteractiveResult = {
  failures: string[];
  stats: {
    total: number;
    opened: number;
    noButton: number;
    noOverlay: number;
    failed: number;
  };
};

/**
 * 交互态巡检：逐页打开首个「新建类」主操作弹层并扫描。
 *
 * 没有安全入口 / 点了没弹层的页面**只计数跳过**，不制造假失败（入口不稳定的保守口径：
 * 各页触发按钮文案与层级差异大，强点会点空甚至误触）；真实违规仍逐页汇总断言。
 */
async function sweepInteractive(page: Page): Promise<InteractiveResult> {
  const paths = await collectPagePaths(page);
  const stats = {
    total: paths.length,
    opened: 0,
    noButton: 0,
    noOverlay: 0,
    failed: 0
  };
  const failures: string[] = [];
  const skipped: string[] = [];
  console.log(`[a11y-pages-interactive] 待巡检页面 ${stats.total} 个`);

  for (const [index, path] of paths.entries()) {
    const label = `${index + 1}/${stats.total} ${path}`;
    try {
      await openPageReady(page, path);
      const result = await openCreateOverlay(page);
      if (result !== "opened") {
        if (result === "no-button") stats.noButton += 1;
        else stats.noOverlay += 1;
        skipped.push(`${path}（${result}）`);
        console.log(`[a11y-pages-interactive] SKIP ${label}（${result}）`);
        continue;
      }
      stats.opened += 1;
      const violations = await scanBlockingViolations(page);
      if (violations.length) {
        failures.push(`${label}\n${formatViolations(violations)}`);
        console.log(
          `[a11y-pages-interactive] FAIL ${label}（${violations.length} 条）`
        );
      } else {
        console.log(`[a11y-pages-interactive] PASS ${label}`);
      }
      await closeOverlay(page);
    } catch (error) {
      stats.failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${label}\n[scan] ${message}`);
      console.log(`[a11y-pages-interactive] FAIL ${label}: ${message}`);
    }
  }

  console.log(
    `[a11y-pages-interactive] 汇总：弹层 ${stats.opened} / 无入口 ${stats.noButton} / ` +
      `无弹层 ${stats.noOverlay} / 失败 ${stats.failed}` +
      (skipped.length ? `\n跳过页面：${skipped.join("、")}` : "")
  );
  return { failures, stats };
}

test.describe("亮色", () => {
  test.skip(
    !LIGHT_ENABLED,
    "全页面 a11y 巡检需 E2E_A11Y_ALL=1（node scripts/e2e-run.mjs a11y:pages）"
  );

  test("a11y 全页面巡检：所有启用页面无 critical/serious 违规", async ({
    page
  }) => {
    // 71 页首访按需编译 + 每页 axe 扫描，串行直开需要可观预算
    test.setTimeout(40 * 60_000);
    const failures = await sweepPages(page, {
      dark: false,
      tag: "a11y-pages"
    });
    assertViolations("亮色", failures);
  });
});

test.describe("暗色", () => {
  test.skip(
    !DARK_ENABLED,
    "全页面暗色 a11y 巡检需 E2E_A11Y_ALL_DARK=1（node scripts/e2e-run.mjs a11y:pages:dark）"
  );

  test("a11y 全页面暗色巡检：所有启用页面无 critical/serious 违规", async ({
    page
  }) => {
    test.setTimeout(40 * 60_000);
    const failures = await sweepPages(page, {
      dark: true,
      tag: "a11y-pages-dark"
    });
    assertViolations("暗色", failures);
  });
});

test.describe("交互态", () => {
  test.skip(
    !INTERACTIVE_ENABLED,
    "全页面交互态 a11y 巡检需 E2E_A11Y_INTERACTIVE=1（node scripts/e2e-run.mjs a11y:pages:interactive）"
  );

  test("a11y 全页面交互态巡检：新建类弹层无 critical/serious 违规", async ({
    page
  }) => {
    test.setTimeout(40 * 60_000);
    const { failures, stats } = await sweepInteractive(page);
    // 一个弹层都没打开说明新建类按钮的匹配口径失效（或种子/权限变了）：
    // 严格模式显式失败，避免「全部跳过」被当成通过（假绿）；报告模式只告警。
    if (stats.opened === 0) {
      const warning = "本轮未打开任何弹层，检查新建类按钮匹配口径";
      if (STRICT) expect(stats.opened, warning).toBeGreaterThan(0);
      else console.log(`[a11y-pages-interactive] 告警：${warning}`);
    }
    assertViolations("交互态", failures);
  });
});
