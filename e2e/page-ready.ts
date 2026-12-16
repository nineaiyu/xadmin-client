import { expect, type Page } from "@playwright/test";

import { FRONT_URL, waitForAppShell, waitForLoadingMaskGone } from "./helpers";
import { waitForVisibleTreeRows } from "./a11y-helpers";

/**
 * 页面直开与「渲染就绪」判定（全页巡检与深层交互巡检共用）。
 *
 * 为什么要单独一层：hash 导航不重建文档，`waitForLoadState("networkidle")` 对同文档
 * 导航立即返回；而页面真正的内容（表格 / 工具栏 / 元数据表单）要等首屏元数据请求回来
 * 才渲染（实测约 1.4s）。只等 DOM 也靠不住——请求在途期间本来就没有 DOM 变化，
 * 静默窗会提前收口。就绪信号 = 内容区 DOM 静默 + 页面级 in-flight 归零 + 树节点到位
 * + loading 遮罩退场。
 */

/**
 * 页面对应的 hash 路由片段。
 *
 * 应用是 hash 路由：直开必须带 `#`（`goto("${FRONT_URL}${path}")` 会落到
 * `#/welcome`，扫到的是首页而不是目标页）。后端菜单里顶层单页会套 `/default`
 * 前缀（href 是 `#/default/chat/index`），而实际路由不带，需按 openMenuPath 的口径归一。
 */
export function routeHash(path: string): string {
  return `#${path.replace(/^\/default(?=\/)/, "")}`;
}

/** 页面级 in-flight 请求计数（每页只挂一次监听） */
const networkTrackers = new WeakMap<Page, { inflight: () => number }>();

function networkTracker(page: Page) {
  const existing = networkTrackers.get(page);
  if (existing) return existing;
  let inflight = 0;
  page.on("request", () => {
    inflight += 1;
  });
  const done = () => {
    inflight = Math.max(0, inflight - 1);
  };
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  const tracker = { inflight: () => inflight };
  networkTrackers.set(page, tracker);
  return tracker;
}

/** 等 in-flight 归零并保持 `quietMs`（上限 `capMs`；长连接 / 轮询页面到点放行） */
export async function waitForNetworkQuiet(
  page: Page,
  options: { quietMs?: number; capMs?: number } = {}
) {
  const { quietMs = 500, capMs = 8_000 } = options;
  const tracker = networkTracker(page);
  const startedAt = Date.now();
  let quietSince = startedAt;
  while (Date.now() - startedAt < capMs) {
    if (tracker.inflight() > 0) quietSince = Date.now();
    else if (Date.now() - quietSince >= quietMs) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * 等内容区渲染落定：`#main-content` 子树 300ms 无 DOM 变化（上限 8s）。
 *
 * 观察对象必须是布局里**持久**的 `#main-content`：页面根组件自身也带
 * `class="main-content"`，路由切换时会被整体替换（观察它会因节点卸载而瞬间「静默」）。
 */
export async function waitForContentSettled(page: Page) {
  await page
    .evaluate(
      () =>
        new Promise<void>(resolve => {
          const root = document.querySelector("#main-content");
          if (!root) {
            resolve();
            return;
          }
          let last = performance.now();
          const startedAt = last;
          const observer = new MutationObserver(() => {
            last = performance.now();
          });
          observer.observe(root, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true
          });
          const tick = () => {
            const now = performance.now();
            if (now - last >= 300 || now - startedAt > 8_000) {
              observer.disconnect();
              resolve();
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        })
    )
    .catch(() => undefined);
}

/** 直开路由并等渲染就绪：内容区 + 树节点 + 异步请求 + loading 遮罩
 *
 * @param options.fresh 用带缓存参数的整文档加载替代同文档 hash 导航。
 *   默认走 hash 导航（快），但**连续导航多页时新页面是异步挂载的**：在旧页面尚未
 *   卸载的窗口里读 DOM 会拿到上一页（页签 / 表格 / 工具栏全是旧的），据此扫描就是
 *   假绿。需要逐页独立、可重复的判定时传 `fresh: true`（整文档重载，代价约 2s/页）。
 */
export async function openPageReady(
  page: Page,
  path: string,
  options: { fresh?: boolean } = {}
) {
  const hash = routeHash(path);
  const url = options.fresh
    ? `${FRONT_URL}/?e2e=${Date.now()}${hash}`
    : `${FRONT_URL}/${hash}`;
  const response = await page.goto(url, {
    waitUntil: "domcontentloaded"
  });
  // 仅 hash 变化属同文档导航：Playwright 不返回 response（null），只拦真实的 HTTP 失败
  if (response && response.status() >= 400) {
    throw new Error(`导航 HTTP ${response.status()}`);
  }
  await waitForAppShell(page);
  // 路由必须真的落在目标页：hash 未生效时 SPA 会停在 welcome，扫描面就变成首页
  if (!page.url().includes(hash)) {
    throw new Error(`路由未落在 ${hash}，实际 ${page.url()}`);
  }
  const content = page.locator(".main-content").first();
  await expect(content).toBeVisible({ timeout: 30_000 });
  await expect(content.locator(":scope > *").first()).toBeVisible({
    timeout: 30_000
  });
  // 先等首屏请求收口（内容渲染的前提），再等 DOM 静默
  await waitForNetworkQuiet(page);
  await waitForContentSettled(page);
  // 树页必须等真实节点：数据未到位时 el-tree 渲染 empty-block，
  // axe 判 aria-required-children critical（见 waitForVisibleTreeRows）
  await waitForVisibleTreeRows(page);
  // 等挂载后的异步请求收敛（轮询页面可能永不 idle，超时即继续），
  // 再等表格/树的 el-loading 遮罩退场：遮罩半透明期扫到的对比度是瞬态假违规
  await page
    .waitForLoadState("networkidle", { timeout: 5_000 })
    .catch(() => undefined);
  await waitForLoadingMaskGone(page);
}
