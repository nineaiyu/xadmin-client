import { expect, test } from "@playwright/test";

import { FRONT_URL, login } from "./helpers";

/**
 * 验证码风控策略可见性 E2E：生效快照 ↔ 运行时同源，评分演练可回读决策。
 *
 * 只读 + 演练（不改配置、不依赖真实登录流量）：管理端「看到的就是实际拦截的」，
 * 以及「调完阈值/规则能立即验证」是本次风险策略可见性的验收口径。
 * 登录挑战的题型与票据链路由 captcha-interactive / captcha-risk 套件覆盖。
 */

const RISK_URL = `${FRONT_URL}/api/settings/captcha/risk`;

test.beforeEach(async ({ page }) => {
  await login(page);
});

test("策略快照带档位、阈值区间与启用规则", async ({ page }) => {
  const body = await (await page.request.get(`${RISK_URL}/policy`)).json();
  expect(body.code, JSON.stringify(body)).toBe(1000);
  const data = body.data;

  expect(["off", "shadow", "enforce"]).toContain(data.mode);
  // 阈值区间与阈值同源：allow 下界为 0、deny 下界等于 deny 阈值
  const byDecision = Object.fromEntries(
    (
      data.decisions as Array<{
        decision: string;
        min_score: number;
        max_score: number;
      }>
    ).map(item => [item.decision, item])
  );
  expect(byDecision.allow.min_score).toBe(0);
  expect(byDecision.deny.min_score).toBe(data.thresholds.deny);
  expect(byDecision.deny.max_score).toBe(100);

  const codes = (data.rules as Array<{ code: string }>).map(item => item.code);
  expect(codes).toContain("honeypot");
  expect(codes).toContain("no_pow");
});

test("策略面板：页面展示档位与评分演练结果", async ({ page }) => {
  await page.goto("/#/settings/captcha");
  await page.getByRole("tab", { name: "风险策略" }).click();
  const panel = page.getByTestId("captcha-risk-policy");
  await expect(panel).toBeVisible({ timeout: 15_000 });
  await expect(panel.getByText("生效策略快照")).toBeVisible();
  await expect(panel.getByText("运行档位")).toBeVisible();

  // 直接给分 75 落在 hard 档：页面演练结果与运行期决策同源
  const scoreInput = panel.locator(".el-input-number input").first();
  await scoreInput.fill("75");
  await scoreInput.blur();
  await panel.getByTestId("captcha-risk-simulate").click();
  await expect(page.getByTestId("captcha-risk-simulate-result")).toContainText(
    "难题"
  );
});

test("评分演练：命中规则与直接给分都给出可读决策", async ({ page }) => {
  const byHits = await (
    await page.request.post(`${RISK_URL}/simulate`, {
      data: { hits: ["honeypot"] }
    })
  ).json();
  expect(byHits.code, JSON.stringify(byHits)).toBe(1000);
  expect(byHits.data.source).toBe("rules");
  expect(byHits.data.reasons).toContain("honeypot");
  expect(byHits.data.decision).toBe("deny");

  const byScore = await (
    await page.request.post(`${RISK_URL}/simulate`, { data: { score: 75 } })
  ).json();
  expect(byScore.code, JSON.stringify(byScore)).toBe(1000);
  expect(byScore.data.source).toBe("score");
  expect(byScore.data.decision).toBe("hard");

  // 空入参显式拒绝（避免「演练通过」的假象）
  const empty = await page.request.post(`${RISK_URL}/simulate`, { data: {} });
  expect(empty.status()).toBe(400);
});
