import { readFile } from "node:fs/promises";

import { expect, test, type Page } from "@playwright/test";

import { BACKEND_URL, getAccessToken, login } from "./helpers";
import {
  cleanupResourceIsolation,
  resetResourceIsolation,
  startResourceIsolation
} from "./resource-isolation";

test.beforeEach(() => resetResourceIsolation());
test.afterEach(async ({ page }) => cleanupResourceIsolation(page));

/**
 * 大屏投屏导出（快照长图 / 页面截图）：窗格旋转与自定义 HTML 的快照封面。
 *
 * 素材走 API 直建（栅格画布：旋转文本 + 时钟 + 带封面的自定义 HTML 窗格），
 * 断言三层：
 * 1. 投屏页把旋转落到窗格（`transform: rotate(30deg)`），iframe 仍按原地址渲染；
 * 2. 接口回读确认 `rotate` / `cover` 被服务端归一化保留；
 * 3. 两个导出按钮各下载一张有效 PNG；且图中出现封面图的品牌蓝像素——
 *    证明 iframe 无法截图时封面确实被画进快照（占位文案不含任何蓝色）。
 */

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function postJson(page: Page, url: string, token: string, data: object) {
  const resp = await page.request.post(url, { headers: auth(token), data });
  const payload = await resp.json();
  expect(
    payload.code,
    `POST ${url} 失败：${JSON.stringify(payload).slice(0, 300)}`
  ).toBe(1000);
  return payload.data as Record<string, string>;
}

/** 下载并校验 PNG：文件名后缀 + PNG 魔数 + 非空体积 */
async function downloadPng(page: Page, testId: string, suffix: string) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId(testId).click()
  ]);
  expect(download.suggestedFilename()).toContain(suffix);
  const filePath = await download.path();
  expect(filePath).toBeTruthy();
  const bytes = await readFile(filePath!);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(bytes.length).toBeGreaterThan(5_000);
  return bytes;
}

/**
 * 统计导出图中的品牌蓝像素占比（logo 主色 #386bf3，阈值取宽松的同色系判定）。
 * 画面里唯一的大面积蓝色来源就是作为封面绘制的 logo；页眉/卡片描边/水印都是
 * 灰阶，图表未参与本用例，所以占比 > 0.2% 即可证明封面被画进快照。
 */
async function blueRatio(page: Page, bytes: Buffer) {
  return page.evaluate(async (base64: string) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return 0;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let hits = 0;
    for (let index = 0; index < data.length; index += 4) {
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      if (blue > 150 && blue > red + 60 && blue > green + 40) hits += 1;
    }
    return hits / (canvas.width * canvas.height);
  }, bytes.toString("base64"));
}

test("大屏导出：旋转窗格与 HTML 快照封面写入快照", async ({ page }) => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const screenName = `E2E导出大屏-${suffix}`;
  const paneText = `ROTATE-${suffix}`;

  await login(page);
  await startResourceIsolation(page);
  const token = await getAccessToken(page);

  // ---- 素材：栅格画布三窗格（旋转文本 / 时钟 / 带封面的自定义 HTML）----
  const screen = await postJson(
    page,
    `${BACKEND_URL}/api/dataset/screens`,
    token,
    {
      name: screenName,
      dashboards: [],
      visibility: "shared",
      layout: [
        {
          pk: "pane-rot",
          type: "text",
          x: 0,
          y: 0,
          w: 4,
          h: 4,
          title: "旋转文本",
          text: paneText,
          size: 32,
          rotate: 30
        },
        {
          pk: "pane-clock",
          type: "clock",
          x: 5,
          y: 0,
          w: 4,
          h: 4,
          title: "时钟",
          size: 28
        },
        {
          pk: "pane-html",
          type: "html",
          x: 0,
          y: 5,
          w: 6,
          h: 4,
          title: "嵌入页",
          url: "https://example.invalid/embed",
          // iframe 内容无法被前端截图：导出时用这张同源图代替
          cover: "/logo.svg"
        }
      ]
    }
  );

  // ---- 接口回读：服务端保留旋转与快照封面 ----
  const detail = await page.request.get(
    `${BACKEND_URL}/api/dataset/screens/${screen.pk}`,
    { headers: auth(token) }
  );
  const saved = (await detail.json()).data as {
    layout: { pk: string; rotate?: number; cover?: string }[];
  };
  expect(saved.layout.find(item => item.pk === "pane-rot")?.rotate).toBe(30);
  const savedHtml = saved.layout.find(item => item.pk === "pane-html");
  expect(savedHtml?.cover).toBe("/logo.svg");

  // ---- 投屏页：旋转落到窗格，iframe 仍按原地址渲染 ----
  await page.goto(`/#/analysis/screen/display?pk=${screen.pk}`);
  const screenRoot = page.locator(".screen-root");
  await expect(screenRoot).toBeVisible({ timeout: 15_000 });
  const rotated = screenRoot.locator('[data-pane-id="pane-rot"]');
  await expect(rotated).toHaveAttribute("style", /rotate\(30deg\)/);
  await expect(rotated.getByText(paneText)).toBeVisible();
  await expect(screenRoot.getByTestId("pane-html")).toHaveAttribute(
    "src",
    "https://example.invalid/embed"
  );
  await expect(screenRoot.getByTestId("pane-clock")).toHaveText(
    /\d{2}:\d{2}:\d{2}/
  );

  // ---- 页面截图：按窗格矩形还原（含旋转），封面被画进图里 ----
  const pageBytes = await downloadPng(page, "screen-export-page", "-page.png");
  expect(await blueRatio(page, pageBytes)).toBeGreaterThan(0.002);

  // ---- 快照长图：纵向堆叠，同样写入封面 ----
  const snapshotBytes = await downloadPng(
    page,
    "screen-export-snapshot",
    "-snapshot.png"
  );
  expect(await blueRatio(page, snapshotBytes)).toBeGreaterThan(0.002);

  // 清理大屏（素材由 API 直建，走 API 删除保持与其它用例一致）
  await page.request.delete(`${BACKEND_URL}/api/dataset/screens/${screen.pk}`, {
    headers: auth(token)
  });
});
