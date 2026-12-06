import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/**
 * 二维码组件（ReQrcode）真实渲染守护。单测对二维码库与画布用的是替身，这里在真实
 * 浏览器里走真实 qrcode + 真实 canvas：
 *
 * 1. 个人中心「MFA 安全」→「绑定 OTP」后出现二维码画布，容器为组件给定的 160px 正方形；
 * 2. 画布是真实位图：既有深色模块也有浅色底（空白画布两者皆为 0），深色占比落在
 *    二维码的正常区间。
 *
 * 只发起绑定、不确认：候选密钥只进绑定缓存（有 TTL），不改账号状态，用例幂等。
 */

test.use({ viewport: { width: 1440, height: 900 } });

/** 绑定流程里的二维码容器 */
const qrcode = (page: Page) => page.locator(".qrcode").first();

test("MFA 绑定二维码：真实库在容器内渲染出可扫码的位图", async ({ page }) => {
  await login(page);
  await page.goto("/#/account-settings");
  const mfaItem = page.getByRole("menuitem", { name: "MFA 安全" });
  await expect(mfaItem).toBeVisible({ timeout: 15_000 });
  await mfaItem.click();
  await page.getByRole("button", { name: "绑定 OTP" }).click();

  const canvas = qrcode(page).locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 15_000 });

  // 容器尺寸即组件的 width
  const box = await qrcode(page).boundingBox();
  expect(Math.round(box?.width ?? 0)).toBe(160);
  expect(Math.round(box?.height ?? 0)).toBe(160);

  const pixels = await canvas.evaluate(node => {
    const element = node as HTMLCanvasElement;
    const ctx = element.getContext("2d");
    if (!ctx) return null;
    const data = ctx.getImageData(0, 0, element.width, element.height).data;
    let dark = 0;
    let light = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      if (data[i] < 128) dark += 1;
      else light += 1;
    }
    return { dark, light, width: element.width, height: element.height };
  });
  if (!pixels) throw new Error("画布拿不到二维绘图上下文");

  // 位图为正方形，边长不小于目标宽度（二维码库按缩放出图，含四周静区）
  expect(pixels.width).toBe(pixels.height);
  expect(pixels.width).toBeGreaterThanOrEqual(160);
  // 深色模块与浅色底都存在，深色占比在二维码的正常区间
  const total = pixels.dark + pixels.light;
  expect(total).toBeGreaterThan(0);
  expect(pixels.dark / total).toBeGreaterThan(0.15);
  expect(pixels.dark / total).toBeLessThan(0.7);
});
