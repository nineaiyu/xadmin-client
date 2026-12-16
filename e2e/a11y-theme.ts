import { expect, type Page } from "@playwright/test";

/**
 * a11y 扫描档的「暗色就绪」信号（全页面档与深层交互档共用，单一来源）。
 *
 * 只加 `html.dark`、不写 localStorage / 站点配置：布局在挂载与 resize 时会把内存态
 * 回写存储（口径见 `theme-dark.e2e.ts` 的 `switchTheme`），而站点配置是跨用例共享状态，
 * 逐页切换会把深色残留带给同库其它 spec。
 *
 * 等待信号取 `html.dark` 的显式底色（`src/style/dark.scss`）：浅色下根元素背景是
 * 透明的，因此「非透明 + 低亮度」既是暗色令牌已生效的证据，也是 axe 对比度链的前提
 * ——根画布透明时 axe 会按白底估算，把暗色页判出成片假违规（见 e2e/README「暗色根画布」）。
 */
export async function enableDark(page: Page) {
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const background = getComputedStyle(
            document.documentElement
          ).backgroundColor;
          const [r, g, b, alpha = 1] = (background.match(/[\d.]+/g) ?? []).map(
            Number
          );
          return (
            alpha > 0 && (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.35
          );
        }),
      { timeout: 10_000 }
    )
    .toBe(true);
}
