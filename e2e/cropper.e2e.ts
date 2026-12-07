import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

/**
 * 头像裁剪器（ReCropper）真实接线守护。单测对裁剪引擎（cropperjs）与右键菜单
 * （vue-tippy）用的是替身，这里在真实浏览器里补上三条链路：
 *
 * 1. 裁剪弹窗打开后引擎就位，右键弹出工具栏，命令落到引擎上（画布旋转 45°）；
 * 2. 点击裁剪区收起菜单（isClose：浮层自身的「点击外部隐藏」）；
 * 3. 上传新图后在新图片元素上重建引擎。这条链路依赖浏览器在 load 与 loadend 两次
 *    回调之间清一次微任务队列（换源的渲染刷新先于 loadend 派发）；jsdom 没有这个
 *    语义，单测只能用替身模拟，真实时序由这里守护。
 *
 * 全程不点弹窗的确定按钮：换图只发生在组件内，不写服务端，用例天然幂等。
 */

test.use({ viewport: { width: 1440, height: 900 } });

/** 头像裁剪弹窗（经个人信息页「更新头像」打开） */
const cropDialog = (page: Page) => page.locator(".el-dialog:visible").first();

/** 弹窗内的裁剪引擎根节点 */
const cropper = (page: Page) =>
  cropDialog(page).locator(".cropper-container").first();

/** 引擎画布内的图片：旋转 / 翻转 / 缩放体现在它的 transform 上（画布容器只承担位移） */
const cropperImage = (page: Page) =>
  cropDialog(page).locator(".cropper-canvas img").first();

/**
 * 工具栏的「上传」图标。按 aria-label 定位：真实 ElUpload 的根节点同样带
 * role=button，且可访问名恰为「上传」，用 role + name 会命中两个元素。
 */
const uploadIcon = (page: Page) => page.getByLabel("上传", { exact: true });

/** 当前可见的工具栏浮层（以「上传」图标识别；tippy 隐藏后节点仍留在 DOM） */
const toolbar = (page: Page) =>
  page
    .locator(".tippy-box:visible")
    .filter({ has: uploadIcon(page) })
    .first();

/** 采集 Vue 运行期告警：只看接线类关键字，避免被页面既有告警干扰 */
function collectVueNoise(page: Page) {
  const noise: string[] = [];
  page.on("console", msg => {
    if (!["error", "warning"].includes(msg.type())) return;
    const text = msg.text();
    if (
      /Extraneous non-props attributes|Failed to resolve (directive|component)/.test(
        text
      )
    ) {
      noise.push(text);
    }
  });
  page.on("pageerror", error => noise.push(String(error)));
  return noise;
}

/** 打开裁剪弹窗并等引擎就位（裁剪框出现） */
async function openCropDialog(page: Page) {
  await login(page);
  await page.goto("/#/account-settings");
  await page.getByRole("button", { name: "更新头像" }).first().click();
  await expect(cropDialog(page)).toBeVisible({ timeout: 15_000 });
  await expect(
    cropDialog(page).locator(".cropper-crop-box").first()
  ).toBeVisible({ timeout: 15_000 });
}

/** 右键裁剪区弹出工具栏 */
async function openToolbar(page: Page) {
  await cropper(page).click({ button: "right" });
  await expect(toolbar(page)).toBeVisible();
}

/** 点一次「顺时针旋转」并断言画布随之旋转 45° */
async function rotateClockwise(page: Page) {
  await toolbar(page)
    .getByRole("button", { name: "顺时针旋转", exact: true })
    .click();
  await expect(cropperImage(page)).toHaveAttribute("style", /rotate\(45deg\)/);
}

test("头像裁剪：引擎就位、右键工具栏命令落到引擎、点击裁剪区收起菜单", async ({
  page
}) => {
  const noise = collectVueNoise(page);
  await openCropDialog(page);
  // 初始为默认头像（静态资源地址，不是 data URL）
  await expect(cropperImage(page)).not.toHaveAttribute("src", /^data:/);

  await openToolbar(page);
  await rotateClockwise(page);

  await cropper(page).click();
  await expect(toolbar(page)).toBeHidden();
  expect(noise).toEqual([]);
});

test("头像裁剪：上传新图后在新图片上重建引擎", async ({ page }) => {
  const noise = collectVueNoise(page);
  await openCropDialog(page);
  await openToolbar(page);
  // 取页面一角作为新图片：截图即合法 PNG，不依赖外部素材
  const buffer = await page.screenshot({
    clip: { x: 0, y: 0, width: 160, height: 120 }
  });

  const chooser = page.waitForEvent("filechooser");
  await uploadIcon(page).click();
  await (
    await chooser
  ).setFiles({
    name: "new-avatar.png",
    mimeType: "image/png",
    buffer
  });

  // 新图以 data URL 进入引擎画布，裁剪框重新出现
  await expect(cropperImage(page)).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
    { timeout: 15_000 }
  );
  await expect(
    cropDialog(page).locator(".cropper-crop-box").first()
  ).toBeVisible({ timeout: 15_000 });

  // 重建后的引擎可用：命令照常落到新实例（新画布从 0° 起转）
  await openToolbar(page);
  await rotateClockwise(page);
  expect(noise).toEqual([]);
});
