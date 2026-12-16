import { expect, test } from "@playwright/test";

/**
 * runtime 扩展运行时加载（条件启用）。
 *
 * 仅当 `VITE_RUNTIME_EXTENSIONS=1` 时运行，默认跳过（不影响默认 E2E / 构建）。
 * 依赖后端 `extensions/acme-demo/1.0.0` 签名示例与
 * `extensions/trusted_keys/acme-demo.pub`：宿主启动后拉取索引并加载扩展，
 * 断言样式 `<link data-xadmin-runtime-ext="acme-demo">` 已注入且无启动报错。
 */
const RUNTIME_EXTENSIONS_ENABLED = process.env.VITE_RUNTIME_EXTENSIONS === "1";

test.describe("runtime 扩展加载", () => {
  test.skip(
    !RUNTIME_EXTENSIONS_ENABLED,
    "需要设置 VITE_RUNTIME_EXTENSIONS=1 启用 runtime 扩展"
  );

  test("示例扩展 acme-demo 从索引加载并注入样式", async ({ page }) => {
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
    await page.goto("/#/login", { waitUntil: "domcontentloaded" });
    const indexResponse = await indexRequest;
    expect(indexResponse.ok()).toBeTruthy();
    const payload = (await indexResponse.json()) as {
      extensions?: Array<{ id?: unknown }>;
    };
    expect(
      (payload.extensions ?? []).some(item => item.id === "acme-demo")
    ).toBe(true);

    const styleLink = page.locator('link[data-xadmin-runtime-ext="acme-demo"]');
    await expect(styleLink).toHaveCount(1, { timeout: 30_000 });
    await expect(styleLink).toHaveAttribute(
      "href",
      "/api/xadmin/extensions/acme-demo/1.0.0/style.css"
    );
    expect(pageErrors).toEqual([]);
    expect(runtimeErrors).toEqual([]);
  });
});
