import AxeBuilder from "@axe-core/playwright";
import { expect } from "@playwright/test";

/**
 * a11y 扫描公共件（自 a11y.e2e.ts 抽出，供亮色基线与暗色回归共用）：
 * 阻断级判定、豁免登记、动画终态复扫与违规摘要。
 */

const IMPACT_BLOCKING = new Set(["critical", "serious"]);

/**
 * 定位开关（`E2E_A11Y_DETAIL=1`）：违规摘要附带命中节点的 HTML 与 axe 实测
 * 对比度（前景 / 背景 / 实测值 / 要求值）。只在本地排障时打开——对比度修复要按
 * 实测数值选令牌档位，靠选择器猜颜色档位会反复返工。
 */
const DETAIL = process.env.E2E_A11Y_DETAIL === "1";

/**
 * 豁免登记（规则 id → 节点选择器摘要的匹配正则）。
 *
 * 2026-10-11 收尾：侧栏菜单最后两项结构性违规已本地收口——EP 的 `el-menu` 根渲染
 * `ul[role=menubar]`，叶子项本应是 `li[role=menuitem]` 直挂其下，但本项目用 `<a>`
 * （router-link / 外链，保留真实 href）包裹叶子项，形成 `menubar > a > li[role=menuitem]`，
 * axe 判 `aria-required-children`（menubar 的子级出现链接）与 `aria-required-parent`
 * （menuitem 的父级是链接）critical。修复 = 把 `menuitem` 语义上移到链接、内层 li 置
 * `presentation`（EP 无键盘焦点导航，不依赖该 li 语义），见
 * `src/layout/components/lay-sidebar/components/SidebarItem.vue`。
 *
 * 2026-11-04 新增一条登记（命令面板打开态扫描面，见下方用例）：
 * `scrollable-region-focusable`（palette-results-scrollbar）——ARIA combobox 模式的
 * 规则误报：结果区内容经输入框 `aria-activedescendant` + ↑↓ 键盘全量可达
 * （scrollIntoView 跟随选中项滚动）；ARIA combobox 模式规定 Tab 应离开组合框，
 * 给 wrap 补 tabindex=0 会凭空插入 Tab 停留点破坏键盘流，tabindex=-1 规则不认
 * （axe 实测仍判违规）。故登记豁免而不是补 tabindex。
 *
 * 此前已消化的豁免：`color-contrast`（主题色收口与对比度修复）、`button-name` /
 * `aria-command-name`（页签「更多」、开关渲染器补名）、`label`（el-switch 渲染器 +
 * 菜单工具栏下拉，分页器下拉经 tableA11y 收口）、`scrollable-region-focusable`
 * （多值标签渲染器 el-scrollbar 补 tabindex）、`svg-img-alt`（Iconify 渲染层统一
 * aria-hidden 后无命中）、`aria-roles .bar`（无命中）。
 *
 * 新增豁免必须先在 `ALLOWED_VIOLATIONS` 注释与 `e2e/README.md` 登记跟踪项，禁止静默放行；
 * 摘除项若在其他扫描面重新命中，按「先本地收口、再登记」路径处理。
 */
const ALLOWED_VIOLATIONS: Record<string, RegExp[]> = {
  "scrollable-region-focusable": [
    /^div\[data-testid="palette-results-scrollbar"\] > \.el-scrollbar__wrap/
  ],
  // 2026-12-15 新增（全页面巡检首次真正生效后暴露，均为**第三方编辑器**的 DOM 结构问题，
  // 不是本仓页面代码）：wangEditor 的内容区 `#w-e-textarea-*` 自带不合法的 role
  // （aria-roles），工具栏按钮只有 `data-tooltip` 没有可访问名（button-name）；
  // CodeMirror 的 `.cm-content` 是 contenteditable 却无可访问名（aria-input-field-name）；
  // vue3-ts-jsoneditor 状态栏文字对比度由组件内部 svelte 样式决定（color-contrast）。
  // 不在第三方 DOM 上打补丁（升级即被覆盖），**复核条件**：升级到支持 ARIA 命名的版本、
  // 或改用自研编辑器时摘除。登记项只覆盖上述选择器：同规则下其它命中节点仍会阻断。
  // 注意 `data-tooltip` / `data-menu-key` 是本仓目前只有 wangEditor 工具栏使用的属性约定；
  // 若将来自研组件也用同名属性做悬浮提示，需把匹配收窄到更精确的选择器，避免掩盖缺名按钮。
  "aria-roles": [/^#w-e-textarea-\d+$/],
  "button-name": [
    /^button\[data-tooltip="[^"]*"\]$/,
    /^button\[data-menu-key="[^"]*"\]$/
  ],
  "aria-input-field-name": [/^\.cm-content$/],
  "color-contrast": [/^\.jse-status-bar-info/]
};

/** axe 阻断级违规摘要（豁免剔除后的最小结构） */
type ViolationSummary = {
  id: string;
  impact: string | null | undefined;
  help: string;
  nodes: string;
  /** `E2E_A11Y_DETAIL=1` 时按节点顺序附带的 HTML + 对比度实测（与 nodes 同序） */
  details?: string[];
};

/** color-contrast 命中节点在 axe 里的实测数据 */
type ContrastData = {
  contrastRatio?: number;
  expectedContrastRatio?: string;
  fgColor?: string;
  bgColor?: string;
};

/** 从 check 结果里取对比度实测（非对比度规则返回 null） */
function contrastDataOf(node: {
  any?: Array<{ data?: unknown }>;
}): ContrastData | null {
  const hit = node.any?.find(check => {
    const data = check.data as ContrastData | undefined;
    return typeof data?.contrastRatio === "number";
  });
  return hit ? (hit.data as ContrastData) : null;
}

/** 单节点定位摘要：HTML 片段 + （对比度规则）实测数值 */
function describeNode(node: {
  html?: string;
  any?: Array<{ data?: unknown }>;
}): string {
  const contrast = contrastDataOf(node);
  const measured = contrast
    ? ` 对比度 ${contrast.contrastRatio}:1（要求 ${contrast.expectedContrastRatio}）` +
      `前景 ${contrast.fgColor} 背景 ${contrast.bgColor}`
    : "";
  return `${node.html ?? ""}${measured}`;
}

/** 判断单条违规是否被豁免：所有命中节点都匹配登记的选择器才算豁免 */
function isAllowed(violation: ViolationSummary): boolean {
  const patterns = ALLOWED_VIOLATIONS[violation.id];
  if (!patterns) return false;
  const targets = violation.nodes.split(" | ").filter(Boolean);
  return (
    targets.length > 0 &&
    targets.every(target => patterns.some(pattern => pattern.test(target)))
  );
}

/** 单次 axe 扫描（阻断级 → 摘要 → 剔除豁免） */
async function scanOnce(
  page: import("@playwright/test").Page
): Promise<ViolationSummary[]> {
  await page.addStyleTag({
    content:
      "*, *::before, *::after { transition: none !important; animation: none !important; }"
  });
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]);
  const { violations } = await builder.analyze();
  return violations
    .filter(violation => IMPACT_BLOCKING.has(violation.impact ?? ""))
    .map(violation => ({
      id: violation.id,
      impact: violation.impact,
      help: violation.help,
      // 保留全部命中节点：豁免判定要求「每个节点都匹配」，截断会让第 6 个起的新命中静默放行
      nodes: violation.nodes.map(node => node.target.join(" ")).join(" | "),
      details: DETAIL
        ? violation.nodes.map(node => describeNode(node))
        : undefined
    }))
    .filter(violation => !isAllowed(violation));
}

/**
 * 扫描并返回阻断级违规摘要（豁免项已剔除）。
 *
 * axe 采样必须在动画终态进行：入场 opacity transition 未结束时，半透明文字与
 * 背景混色会拉低对比度，产生瞬态 color-contrast 假违规（首扫偶发、隔离重跑必过）。
 * 注入样式让所有动画立即跳到终态仍不足以覆盖 JS 驱动的入场（登录页第三方登录区
 * 异步渲染），故命中违规时**等一拍复扫**，以稳定后的结果判定（真实缺陷复扫仍在）。
 */
export async function scanBlockingViolations(
  page: import("@playwright/test").Page
): Promise<ViolationSummary[]> {
  const first = await scanOnce(page);
  if (first.length === 0) return first;
  await page.waitForTimeout(500);
  return scanOnce(page);
}

export function formatViolations(violations: ViolationSummary[]): string {
  return violations
    .map(violation => {
      // 汇报只展示前 5 个节点（完整集合已在豁免判定中使用）
      const nodes = violation.nodes.split(" | ").slice(0, 5).join(" | ");
      const details = (violation.details ?? [])
        .slice(0, 5)
        .map(detail => `\n    ↳ ${detail}`)
        .join("");
      return `[${violation.impact}] ${violation.id}（${violation.help}）→ ${nodes}${details}`;
    })
    .join("\n");
}

/**
 * 等页面上「可见的树」渲染出真实节点再扫描。
 *
 * el-tree 数据未到位时渲染 `.el-tree__empty-block`（role=tree 的子节点不是 treeitem），
 * axe 判 `aria-required-children` critical——并行高负载下采样到该瞬态即失败
 * （2026-09-25 探针实测：empty-block 命中 / 无子节点与含 treeitem 均不命中）。
 * 页面上没有可见树时直接跳过，不引入多余等待。
 */
export async function waitForVisibleTreeRows(
  page: import("@playwright/test").Page
) {
  const tree = page.locator(".el-tree:visible").first();
  if ((await tree.count()) === 0) return;
  await expect(tree.locator(".el-tree-node").first()).toBeVisible({
    timeout: 15_000
  });
}
