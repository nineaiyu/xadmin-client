/**
 * 风险分级 E2E：enforce 档的 allow 静默 PoW 与 light（PoW 点击）路径。
 *
 * 配置经设置端点热更，用例幂等：结束后恢复 off + image + 登录验证码关闭。
 * 仅 chromium/webkit 双浏览器跑，依赖 tests/settings_e2e.py 的 RISK_MODE=off 基线。
 */

import { createHash, createHmac, randomBytes } from "node:crypto";

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Cookie, type Page } from "@playwright/test";

import {
  ADMIN,
  FRONT_URL,
  captureSettings,
  login,
  restoreSettings,
  waitForAppShell
} from "./helpers";

/** 设置页原值捕获面：不假设部署默认值（服务端/种子变更后仍能原样还原） */
const SETTING_PATHS = [
  "/api/settings/captcha/general",
  "/api/settings/captcha/interactive",
  "/api/settings/login/auth",
  "/api/settings/captcha/risk"
];
const SETTING_KEYS = [
  "CAPTCHA_ENABLED",
  "CAPTCHA_ENABLED_TYPES",
  "CAPTCHA_TRACK_CHECK_ENABLED",
  "SECURITY_LOGIN_CAPTCHA_ENABLED",
  "CAPTCHA_RISK_MODE",
  "CAPTCHA_RISK_TRUST_PRIVATE_NETWORKS",
  "CAPTCHA_RISK_T_ALLOW",
  "CAPTCHA_RISK_T_LIGHT",
  "CAPTCHA_RISK_T_HARD",
  "CAPTCHA_RISK_T_DENY",
  "CAPTCHA_FAIL_STEP",
  "CAPTCHA_POW_ENABLED",
  "CAPTCHA_POW_BITS_LIGHT"
];

const ENV = {
  v: 1,
  timezone: "Asia/Shanghai",
  language: "zh-CN",
  screen: { width: 1920, height: 1080, dpr: 1 }
};

function verifySign(
  ck: string,
  challengeId: string,
  type: string,
  answer: unknown,
  genTime: number
) {
  const digest = createHash("sha256")
    .update(JSON.stringify(answer))
    .digest("hex");
  const canonical = [challengeId, type, "login", digest, String(genTime)].join(
    "|"
  );
  return createHmac("sha256", ck).update(canonical).digest("hex");
}

async function postJson(
  page: Page,
  path: string,
  data: object,
  headers: Record<string, string> = {}
) {
  return page.request.post(`${FRONT_URL}${path}`, { data, headers });
}

// 非 Chrome UA：避免 ua_mismatch（请求不带 sec-ch-ua）把分数推到 deny，
// 保证本用例只验证「阶梯强制难题」这一条规则。
const PLAIN_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36";
const PLAIN_HEADERS = { "User-Agent": PLAIN_UA };

async function patchSetting(page: Page, path: string, data: object) {
  const resp = await page.request.patch(`${FRONT_URL}${path}`, { data });
  expect(resp.ok(), `${path} PATCH ${resp.status()}`).toBeTruthy();
}

async function waitForFlow(page: Page, flow: "always" | "adaptive") {
  await expect
    .poll(
      async () => {
        const resp = await page.request.get(
          `${FRONT_URL}/api/identity/auth/capabilities`
        );
        const body = await resp.json().catch(() => ({}));
        return body?.data?.basic?.captcha_flow;
      },
      { timeout: 15_000 }
    )
    .toBe(flow);
}

async function configure(page: Page, risk: object) {
  await patchSetting(page, "/api/settings/captcha/general", {
    CAPTCHA_ENABLED: true
  });
  await patchSetting(page, "/api/settings/captcha/interactive", {
    CAPTCHA_ENABLED_TYPES: ["slide", "rotate", "click", "wordorder"],
    CAPTCHA_TRACK_CHECK_ENABLED: true
  });
  await patchSetting(page, "/api/settings/login/auth", {
    SECURITY_LOGIN_CAPTCHA_ENABLED: true
  });
  await patchSetting(page, "/api/settings/captcha/risk", risk);
  await waitForFlow(page, "adaptive");
  // 配置热更经广播异步落地：读回服务端值确认「启用 + 题型包含 wordorder」都已生效，
  // 否则 challenge 可能落在旧快照上按「未启用/题型为空」返回 400 captcha_invalid
  await expect
    .poll(
      async () => {
        const general = await page.request.get(
          `${FRONT_URL}/api/settings/captcha/general`
        );
        const interactive = await page.request.get(
          `${FRONT_URL}/api/settings/captcha/interactive`
        );
        const g = (
          (await general.json().catch(() => ({}))) as {
            data?: { CAPTCHA_ENABLED?: boolean };
          }
        )?.data;
        const i = (
          (await interactive.json().catch(() => ({}))) as {
            data?: { CAPTCHA_ENABLED_TYPES?: string[] };
          }
        )?.data;
        return {
          enabled: g?.CAPTCHA_ENABLED === true,
          hasWord: (i?.CAPTCHA_ENABLED_TYPES ?? []).includes("wordorder")
        };
      },
      { timeout: 15_000 }
    )
    .toEqual({ enabled: true, hasWord: true });
}

async function restoreCaptchaSettings(
  page: Page,
  baseline: Awaited<ReturnType<typeof captureSettings>>
) {
  await restoreSettings(page, baseline);
  // 风险模式决定能力清单里的 captcha_flow：等热更到位再交给下一 spec
  const mode = baseline["/api/settings/captcha/risk"]?.CAPTCHA_RISK_MODE;
  if (mode !== undefined)
    await waitForFlow(page, mode === "off" ? "always" : "adaptive").catch(
      () => undefined
    );
}

test.describe("验证码风险分级 enforce", () => {
  let adminCookies: Cookie[] = [];
  let settingsBaseline: Awaited<ReturnType<typeof captureSettings>> = {};

  test.beforeEach(async ({ page }) => {
    await login(page);
    adminCookies = await page.context().cookies();
    settingsBaseline = await captureSettings(page, SETTING_PATHS, SETTING_KEYS);
  });

  test.afterEach(async ({ page }) => {
    await page.context().addCookies(adminCookies);
    await restoreCaptchaSettings(page, settingsBaseline).catch(() => undefined);
  });

  test("可信网段：enforce 下静默 PoW 后登录", async ({ page }) => {
    // 配置热更 + 登录等待 + 路由兜底会挤占默认 60s 预算
    test.setTimeout(120_000);
    await configure(page, {
      CAPTCHA_RISK_MODE: "enforce",
      CAPTCHA_RISK_TRUST_PRIVATE_NETWORKS: true
    });

    await page.context().clearCookies();
    await page.goto("/#/login");
    await page.getByPlaceholder("账号").fill(ADMIN.username);
    await page.getByPlaceholder("密码").fill(ADMIN.password);
    await page.getByRole("button", { name: "登录", exact: true }).click();

    // allow 不再直接发票：UI 只出现一次「点击验证」的静默 PoW
    await page.getByTestId("captcha-pow-solve").click();
    // 登录成功后进入应用壳；webkit 高负载下路由挂起由 waitForAppShell 硬跳兜底
    await waitForAppShell(page);
    await expect(page.getByTestId("captcha-panel")).toHaveCount(0);
  });

  test("失败阶梯：连续失败后下一题强制难题型", async ({ page }) => {
    await configure(page, {
      CAPTCHA_RISK_MODE: "enforce",
      CAPTCHA_RISK_TRUST_PRIVATE_NETWORKS: false,
      CAPTCHA_FAIL_STEP: "1,8,20",
      // 本用例只验证「失败阶梯强制难题」：高风险环境信号在不同浏览器/平台
      // 组合下可能直接落 deny（challenge 400 captcha_invalid）。只抬高 deny
      // 阈值，保持其余档位按默认分布，首题仍为交互式 wordorder
      CAPTCHA_RISK_T_DENY: 99
    });

    const riskyEnv = { ...ENV, webdriver: true, timezone: "Not/AZone" };
    // 唯一账号维度隔离失败阶梯计数：双浏览器共享 Redis，避免上一轮失败计数导致冷却
    const account = `e2e-fail-ladder-${Date.now()}`;
    const first = await postJson(
      page,
      "/api/identity/auth/captcha/challenge",
      {
        scene: "login",
        action: "identity.login.basic",
        env: riskyEnv,
        account
      },
      PLAIN_HEADERS
    );
    if (!first.ok()) {
      throw new Error(
        `challenge 失败: HTTP ${first.status()} ${(await first.text()).slice(0, 300)}`
      );
    }
    const firstData = (await first.json()).data;
    expect(firstData.type).toBe("wordorder");

    const answer = { points: [] };
    const genTime = Math.floor(Date.now() / 1000);
    const body: Record<string, unknown> = {
      challenge_id: firstData.challenge_id,
      type: firstData.type,
      scene: "login",
      answer,
      action: "identity.login.basic",
      env: riskyEnv,
      account,
      gen_time: genTime,
      nonce: randomBytes(16).toString("hex")
    };
    if (firstData.ck) {
      body.sign = verifySign(
        firstData.ck,
        firstData.challenge_id,
        firstData.type,
        answer,
        genTime
      );
    }
    const failed = await postJson(
      page,
      "/api/identity/auth/captcha/verify",
      body,
      PLAIN_HEADERS
    );
    if (!failed.ok()) {
      throw new Error(
        `verify 失败: HTTP ${failed.status()} ${(await failed.text()).slice(0, 300)}`
      );
    }
    expect((await failed.json()).data.passed).toBe(false);

    // 干净环境本身是 0 分（allow）；阶梯第一档必须把它抬成 hard
    const next = await postJson(
      page,
      "/api/identity/auth/captcha/challenge",
      {
        scene: "login",
        action: "identity.login.basic",
        env: ENV,
        account
      },
      PLAIN_HEADERS
    );
    if (!next.ok()) {
      throw new Error(
        `第二次 challenge 失败: HTTP ${next.status()} ${(await next.text()).slice(0, 300)}`
      );
    }
    const nextData = (await next.json()).data;
    expect(nextData.type).toBe("wordorder");
  });

  test("light：点击验证完成 PoW 后登录", async ({ page }) => {
    // axe 全量分析 + 登录等待在 4 vCPU runner 上会挤占超时预算，单独放宽
    test.setTimeout(180_000);
    await configure(page, {
      CAPTCHA_RISK_MODE: "enforce",
      CAPTCHA_RISK_TRUST_PRIVATE_NETWORKS: false,
      // 无头浏览器的 webdriver / UA 信号可到 ~85 分；把 light 区间放宽到 86
      CAPTCHA_RISK_T_ALLOW: 0,
      CAPTCHA_RISK_T_LIGHT: 86,
      CAPTCHA_RISK_T_HARD: 87,
      CAPTCHA_RISK_T_DENY: 88,
      CAPTCHA_POW_ENABLED: true,
      CAPTCHA_POW_BITS_LIGHT: 4
    });

    // 零第三方外发：记录登录 + 验证码链路的所有 HTTP(S) 请求
    const external: string[] = [];
    const allowedHosts = new Set([
      new URL(FRONT_URL).hostname,
      "localhost",
      "127.0.0.1"
    ]);
    page.on("request", request => {
      try {
        const url = new URL(request.url());
        if (
          ["http:", "https:"].includes(url.protocol) &&
          !allowedHosts.has(url.hostname)
        ) {
          external.push(request.url());
        }
      } catch {
        // 忽略非标准 URL
      }
    });
    // 不能与 loginWithForm 并发：axe 在 WebKit 上耗时较长时会触发其 60s 落地超时，
    // 同时阻塞 PoW 点击；改为与「可信网段」用例一致的手动提交 → 等 PoW → axe → 点求解。
    await page.context().clearCookies();
    await page.goto("/#/login");
    await page.getByPlaceholder("账号").fill(ADMIN.username);
    await page.getByPlaceholder("密码").fill(ADMIN.password);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByTestId("captcha-pow")).toBeVisible({
      timeout: 15_000
    });
    // 无障碍：验证码浮层（PoW 路径）无 critical/serious 违规
    await page.waitForTimeout(500);
    const a11y = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa"])
      .analyze();
    const blocking = a11y.violations.filter(violation =>
      ["critical", "serious"].includes(violation.impact ?? "")
    );
    expect(blocking, JSON.stringify(blocking.map(item => item.id))).toEqual([]);
    await page.getByTestId("captcha-pow-solve").click();
    // webkit 高负载下路由挂起由 waitForAppShell 硬跳兜底
    await waitForAppShell(page);
    expect(external, external.join(",")).toEqual([]);
  });
});

test("验证码设置页：风险策略页签渲染配置与规则表", async ({ page }) => {
  await login(page);
  await page.goto("/#/settings/captcha");
  await page.getByRole("tab", { name: "风险策略", exact: true }).click();
  await expect(page.getByTestId("captcha-risk-guide")).toBeVisible({
    timeout: 15_000
  });
  await expect(page.getByTestId("captcha-risk-rules")).toBeVisible({
    timeout: 15_000
  });
  await expect(page.getByTestId("captcha-risk-rules-save")).toBeVisible();
  await expect(page.getByTestId("captcha-risk-compliance")).toBeVisible();
  await expect(page.getByText("env_headless").first()).toBeVisible();
});
