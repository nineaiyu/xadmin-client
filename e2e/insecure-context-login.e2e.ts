import { expect, test } from "@playwright/test";

import { loginWithForm } from "./helpers";
import { E2E_INSECURE_HOST } from "./insecure-host";

/**
 * 非安全上下文登录守护（认证 Cookie 的 Secure 自动判定）。
 *
 * 背景：5.0.2 发布镜像在「局域网 IP + HTTP」部署下登录成功即掉线——认证 Cookie 恒带
 * `secure: true`，浏览器在非安全上下文里静默丢弃该 Cookie。修复后
 * `src/utils/auth.ts` 的 `cookieSecure()` 按 `window.isSecureContext` 自动判定。
 * 既有 E2E 的页面起点全是 localhost（安全上下文），覆盖不到该分支，本用例补上：
 *
 * - 页面起点换成 `E2E_INSECURE_HOST`（Chromium 主机名解析规则映射到回环地址），
 *   浏览器视角是「非可信来源 + HTTP」；
 * - 先硬断言 `isSecureContext === false`：环境不再成立时用例必须失败，不允许空转通过；
 * - 真实表单登录后断言认证 Cookie 已写入且不带 Secure，整页刷新后会话保持。
 *
 * 两档认证承载都适用：header 档由 JS 写 Cookie，cookie 档由服务端 Set-Cookie 下发，
 * 带上 Secure 都会在该来源被浏览器拒收。
 */

const insecureBaseURL = `http://${E2E_INSECURE_HOST}:${process.env.E2E_FRONT_PORT ?? "8848"}`;

test.use({
  baseURL: insecureBaseURL,
  launchOptions: {
    args: [`--host-resolver-rules=MAP ${E2E_INSECURE_HOST} 127.0.0.1`]
  }
});

test.beforeEach(async ({ browserName }) => {
  test.skip(
    browserName !== "chromium",
    "主机名解析规则是 Chromium 启动参数；判定逻辑与浏览器无关，单浏览器守护"
  );
  test.skip(
    Boolean(process.env.E2E_BASE_URL),
    "容器化跑批复用宿主服务，回环地址映射不成立"
  );
});

test("非安全上下文登录：认证 Cookie 不带 Secure，刷新后会话保持", async ({
  page
}) => {
  await page.goto("/#/login");
  const isSecureContext = await page.evaluate(() => window.isSecureContext);
  expect(
    isSecureContext,
    `${insecureBaseURL} 应为非安全上下文，否则本用例失去意义`
  ).toBe(false);

  await loginWithForm(page);
  await expect(page.locator("#main-content")).toBeVisible();

  const access = (await page.context().cookies(insecureBaseURL)).find(
    cookie => cookie.name === "X-Token"
  );
  expect(access, "登录后浏览器应保有 X-Token Cookie").toBeDefined();
  expect(access?.secure).toBe(false);

  await page.reload();
  await expect(page.locator("#main-content")).toBeVisible({
    timeout: 30_000
  });
});
