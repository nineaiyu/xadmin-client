import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/**
 * runtime 扩展运行时加载（默认启用）。
 *
 * 开关语义与宿主一致：默认开启，仅当 `VITE_RUNTIME_EXTENSIONS` 显式为 "0" / "false"
 * （忽略大小写与首尾空白）时关闭并跳过本用例。
 * 依赖后端 `extensions/acme-demo/1.0.0` 签名示例与
 * `extensions/trusted_keys/acme-demo.pub`：宿主启动后拉取索引并加载扩展，
 * 断言 import map 共享运行时、样式注入以及示例组件的真实交互（登录后在
 * navbar-actions 槽位渲染：面板开关 / 计数 / 输入回显 / 词条本地化）。
 */
const RUNTIME_EXTENSIONS_FLAG = (process.env.VITE_RUNTIME_EXTENSIONS ?? "")
  .trim()
  .toLowerCase();
const RUNTIME_EXTENSIONS_ENABLED =
  RUNTIME_EXTENSIONS_FLAG !== "0" && RUNTIME_EXTENSIONS_FLAG !== "false";

const EXPECTED_IMPORT_MAP = {
  vue: "/src/sdk/runtimeShims/vue.ts",
  "vue-router": "/src/sdk/runtimeShims/vue-router.ts",
  pinia: "/src/sdk/runtimeShims/pinia.ts",
  "element-plus": "/src/sdk/runtimeShims/element-plus.ts",
  "@element-plus/icons-vue": "/src/sdk/runtimeShims/element-plus-icons-vue.ts",
  echarts: "/src/sdk/runtimeShims/echarts.ts",
  "@xadmin-io/sdk": "/src/sdk/runtimeShims/xadmin-sdk.ts"
};

test.describe("runtime 扩展加载", () => {
  test.skip(
    !RUNTIME_EXTENSIONS_ENABLED,
    "VITE_RUNTIME_EXTENSIONS 显式为 0 / false 时跳过 runtime 扩展用例"
  );

  test("示例扩展 acme-demo 从索引加载并经共享运行时交互", async ({ page }) => {
    const pageErrors: string[] = [];
    const runtimeErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    page.on("console", message => {
      const text = message.text();
      if (
        message.type() === "error" &&
        (text.includes("[runtime-extensions]") || text.includes("[boot]"))
      ) {
        runtimeErrors.push(text);
      }
    });

    const indexRequest = page.waitForResponse(response =>
      response.url().endsWith("/api/xadmin/extensions/index.json")
    );
    // 入口 URL 带清单文件哈希查询串（校验 fetch 与 import() 共用同一 URL，绕开模块映射与 immutable 缓存）
    let entryUrl = "";
    const entryRequest = page.waitForResponse(response => {
      const url = response.url();
      if (
        !/\/api\/xadmin\/extensions\/acme-demo\/1\.0\.0\/entry\.js(\?v=[0-9a-f]+)?$/.test(
          url
        )
      ) {
        return false;
      }
      entryUrl = url;
      return true;
    });
    await login(page);

    const indexResponse = await indexRequest;
    expect(indexResponse.ok()).toBeTruthy();
    const payload = (await indexResponse.json()) as {
      extensions?: Array<{ id?: unknown }>;
    };
    expect(
      (payload.extensions ?? []).some(item => item.id === "acme-demo")
    ).toBe(true);
    expect((await entryRequest).ok()).toBeTruthy();
    expect(entryUrl).toMatch(/\/entry\.js\?v=[0-9a-f]{16}$/);

    // 共享运行时：宿主注入的同源 import map 指向 shim 模块
    const importMap = await page.evaluate(() => {
      const element = document.querySelector('script[type="importmap"]');
      if (!element) return null;
      try {
        return JSON.parse(element.textContent ?? "") as {
          imports?: Record<string, string>;
        };
      } catch {
        return null;
      }
    });
    expect(importMap?.imports).toEqual(EXPECTED_IMPORT_MAP);

    // 图标共享：经真实 import map 加载宿主 shim，并能用宿主 Vue 实例渲染出 SVG
    const iconRender = await page.evaluate(async () => {
      const [{ createApp, h }, icons] = await Promise.all([
        import("vue"),
        import("@element-plus/icons-vue")
      ]);
      const host = document.createElement("div");
      host.dataset.testid = "runtime-icon-probe";
      document.body.appendChild(host);
      const app = createApp({ render: () => h(icons.MagicStick) });
      app.mount(host);
      const svg = host.querySelector("svg");
      const rendered = Boolean(svg);
      app.unmount();
      host.remove();
      return {
        rendered,
        name: (icons.MagicStick as { name?: string }).name ?? null
      };
    });
    expect(iconRender).toEqual({ rendered: true, name: "MagicStick" });

    const styleLink = page.locator('link[data-xadmin-runtime-ext="acme-demo"]');
    await expect(styleLink).toHaveCount(1, { timeout: 30_000 });
    await expect(styleLink).toHaveAttribute(
      "href",
      /^\/api\/xadmin\/extensions\/acme-demo\/1\.0\.0\/style\.css\?v=[0-9a-f]{16}$/
    );

    // 真实组件：登录后挂载到宿主 navbar-actions 槽位（依赖 vue / element-plus / @xadmin-io/sdk）
    const trigger = page.getByTestId("acme-demo-trigger").first();
    await expect(trigger).toBeVisible({ timeout: 30_000 });
    await expect(trigger).toHaveText(/Acme (示例|Demo)/);
    expect(await trigger.textContent()).not.toContain("acmeDemo.");

    await trigger.click();
    const panel = page.getByTestId("acme-demo-panel");
    await expect(panel).toBeVisible();
    const count = panel.getByTestId("acme-demo-count");
    await expect(count).toHaveText("0");

    await panel.getByTestId("acme-demo-increment").click();
    await expect(count).toHaveText("1");
    await panel.getByTestId("acme-demo-decrement").click();
    await expect(count).toHaveText("0");

    await panel.locator(".acme-demo-note input").fill("hello-runtime");
    const echo = panel.getByTestId("acme-demo-echo");
    await expect(echo).toContainText("hello-runtime");
    expect(await echo.textContent()).not.toContain("acmeDemo.");

    await panel.locator(".acme-demo-close").click();
    await expect(panel).toHaveCount(0);

    // 热重载 / 热卸载：Vite dev 下动态导入宿主 SDK 门面（与宿主共享同一模块实例）
    const reloadState = await page.evaluate(async () => {
      const sdkPath = "/src/sdk/plugin/index.ts";
      const sdk = (await import(
        /* @vite-ignore */ sdkPath
      )) as typeof import("@xadmin-io/sdk");
      const result = await sdk.reloadRuntimeExtension("acme-demo");
      return {
        ok: result.ok,
        code: result.code,
        version: result.version,
        loaded: sdk.isRuntimeExtensionLoaded("acme-demo")
      };
    });
    expect(reloadState.ok).toBe(true);
    expect(reloadState.version).toBe("1.0.0");
    expect(reloadState.loaded).toBe(true);
    await expect(styleLink).toHaveCount(1);
    await expect(trigger).toBeVisible();

    const unloadState = await page.evaluate(async () => {
      const sdkPath = "/src/sdk/plugin/index.ts";
      const sdk = (await import(
        /* @vite-ignore */ sdkPath
      )) as typeof import("@xadmin-io/sdk");
      sdk.unloadRuntimeExtension("acme-demo");
      return {
        loaded: sdk.isRuntimeExtensionLoaded("acme-demo"),
        locale: sdk.transformI18n("acmeDemo.title")
      };
    });
    expect(unloadState.loaded).toBe(false);
    expect(unloadState.locale).toBe("acmeDemo.title");
    await expect(styleLink).toHaveCount(0);
    await expect(trigger).toHaveCount(0);

    const restoreState = await page.evaluate(async () => {
      const sdkPath = "/src/sdk/plugin/index.ts";
      const sdk = (await import(
        /* @vite-ignore */ sdkPath
      )) as typeof import("@xadmin-io/sdk");
      const result = await sdk.reloadRuntimeExtension("acme-demo");
      return {
        ok: result.ok,
        code: result.code,
        loaded: sdk.isRuntimeExtensionLoaded("acme-demo"),
        locale: sdk.transformI18n("acmeDemo.title")
      };
    });
    expect(restoreState.ok).toBe(true);
    expect(restoreState.loaded).toBe(true);
    expect(restoreState.locale).not.toBe("acmeDemo.title");
    await expect(styleLink).toHaveCount(1);
    await expect(trigger).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });
});
