import http from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

/**
 * 插件市场（独立官方包 xadmin-market / 模块 plugin_market）：
 * 市场页签目录与官方内置包只读表、插件源新增 / 测试连接 / 刷新、详情抽屉与安装确认（不落盘）、
 * 登录用户评价提交、管理端评价审核隐藏 / 恢复、源删除自清理。
 * 外部索引由用例内临时 HTTP 服务提供（127.0.0.1，需显式开启 allow_private_network）。
 */
const PACKAGE_ID = "e2e_market_plugin";
const PLUGIN_NAME = "E2E 市场插件";
const SOURCE_PREFIX = "E2E 索引源";
const REVIEW_CONTENT = "E2E 市场评价：目录详情与安装确认均可正常使用。";

type SourceCreatePayload = {
  data?: { source?: { id?: number } };
};

type ReviewPayload = {
  data?: { review?: { id?: number } };
};

function buildIndexPayload() {
  return {
    schemaVersion: 1,
    source: { id: "e2e-source", name: "E2E 索引源" },
    generatedAt: "2026-12-21T00:00:00Z",
    plugins: [
      {
        id: PACKAGE_ID,
        name: PLUGIN_NAME,
        summary: "插件市场 E2E 示例条目",
        description: "用于插件市场端到端验证的目录条目（不执行真实安装）",
        categories: ["e2e"],
        tags: ["e2e", "market"],
        author: "e2e",
        license: "MIT",
        homepage: "https://example.com/e2e",
        repository: "https://example.com/e2e/repo",
        latest: "1.0.0",
        versions: [
          {
            version: "1.0.0",
            host: ">=6.0,<7",
            sdk: { backend: ">=2,<3" },
            publishedAt: "2026-12-21T00:00:00Z",
            size: 1024,
            sha256: "a".repeat(64),
            downloadUrl: `plugins/${PACKAGE_ID}-1.0.0.xadminpkg`,
            permissions: ["extension.register"],
            changelog: "初始版本",
            deprecated: false
          }
        ]
      }
    ]
  };
}

function startIndexServer(): Promise<{ server: http.Server; url: string }> {
  return new Promise(resolve => {
    const body = JSON.stringify(buildIndexPayload());
    const server = http.createServer((request, response) => {
      if (request.url === "/xadmin-plugin-index.json") {
        response.writeHead(200, { "Content-Type": "application/json" });
        response.end(body);
        return;
      }
      response.writeHead(404, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ detail: "not found" }));
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as AddressInfo;
      resolve({
        server,
        url: `http://127.0.0.1:${address.port}/xadmin-plugin-index.json`
      });
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise(resolve => server.close(() => resolve()));
}

test.describe("插件市场", () => {
  test("市场目录、插件源、详情、评价与审核闭环", async ({ page }) => {
    test.setTimeout(120_000);
    const { server, url } = await startIndexServer();
    const sourceName = `${SOURCE_PREFIX} ${Date.now()}`;
    const pageErrors: string[] = [];
    page.on("pageerror", error => pageErrors.push(error.message));
    let sourceId: number | undefined;
    try {
      await login(page);
      await page.goto("/#/system/plugin-market/index");
      await expect(page.getByTestId("plugin-market-page")).toBeVisible();
      await expect(page.getByTestId("market-catalog")).toBeVisible();
      // 官方内置包只读表（19 个官方包的投影）
      await expect(page.getByTestId("market-builtin-table")).toBeVisible({
        timeout: 30_000
      });
      await expect(page.getByTestId("market-builtin")).toContainText(
        "plugin_market"
      );

      // ---- 插件源：新增（允许私网）→ 保存 → 测试连接 → 刷新 ----
      await page.getByRole("tab", { name: "插件源", exact: true }).click();
      await expect(page.getByTestId("market-sources-panel")).toBeVisible();
      await page.getByTestId("market-sources-create").click();
      await expect(page.getByTestId("market-source-form-drawer")).toBeVisible();
      await page.getByTestId("market-source-name").fill(sourceName);
      await page.getByTestId("market-source-url").fill(url);
      await page.getByTestId("market-source-private-network").click();
      await expect(
        page.getByTestId("market-source-private-network-warn")
      ).toBeVisible();
      const createResponse = page.waitForResponse(
        response =>
          /\/api\/xadmin\/plugin-market\/sources$/.test(
            new URL(response.url()).pathname
          ) && response.request().method() === "POST"
      );
      await page.getByTestId("market-source-save-btn").click();
      const created = await createResponse;
      expect(created.ok()).toBeTruthy();
      const createdPayload = (await created.json()) as SourceCreatePayload;
      sourceId = createdPayload.data?.source?.id;
      expect(sourceId).toBeTruthy();
      await expect(page.getByTestId("market-source-form-drawer")).toBeHidden();
      await expect(
        page.getByTestId(`market-source-edit-${sourceId}`)
      ).toBeVisible();

      await page.getByTestId(`market-source-edit-${sourceId}`).click();
      await expect(page.getByTestId("market-source-form-drawer")).toBeVisible();
      const testResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/sources/${sourceId}/test` &&
          response.request().method() === "POST"
      );
      await page.getByTestId("market-source-test-btn").click();
      const tested = await testResponse;
      expect(tested.ok()).toBeTruthy();
      await expect(page.getByTestId("market-source-test-result")).toContainText(
        "1"
      );
      await page.getByTestId("market-source-cancel-btn").click();
      await expect(page.getByTestId("market-source-form-drawer")).toBeHidden();

      const refreshResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/sources/${sourceId}/refresh` &&
          response.request().method() === "POST"
      );
      await page.getByTestId(`market-source-refresh-${sourceId}`).click();
      const refreshed = await refreshResponse;
      expect(refreshed.ok()).toBeTruthy();

      // ---- 市场：刷新目录 → 卡片 → 详情 → 安装确认（取消，不落盘） ----
      await page.getByRole("tab", { name: "市场", exact: true }).click();
      await expect(page.getByTestId("market-catalog")).toBeVisible();
      const catalogResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            "/api/xadmin/plugin-market/catalog" &&
          !new URL(response.url()).searchParams.has("origin") &&
          response.request().method() === "GET"
      );
      await page.getByTestId("market-refresh").click();
      await catalogResponse;
      await expect(page.getByTestId(`market-card-${PACKAGE_ID}`)).toBeVisible({
        timeout: 30_000
      });

      const detailResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
          `/api/xadmin/plugin-market/plugins/${PACKAGE_ID}`
      );
      await page.getByTestId(`market-view-${PACKAGE_ID}`).click();
      await detailResponse;
      await expect(page.getByTestId("market-detail-drawer")).toBeVisible();
      await expect(page.getByTestId("market-detail-panel")).toContainText(
        PLUGIN_NAME
      );
      await page.getByTestId("market-detail-install").click();
      await expect(page.getByTestId("market-install-confirm")).toBeVisible();
      await expect(
        page.getByTestId("market-install-permission-extension.register")
      ).toBeVisible();
      await expect(page.getByTestId("market-install-trust")).toBeVisible();
      await page.getByTestId("market-install-cancel").click();
      await expect(page.getByTestId("market-install-confirm")).toBeHidden();

      // ---- 详情内提交评价（登录用户 upsert） ----
      await page.getByTestId("market-review-star-5").click();
      await page.getByTestId("market-review-content").fill(REVIEW_CONTENT);
      const reviewResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/plugins/${PACKAGE_ID}/reviews` &&
          response.request().method() === "POST"
      );
      await page.getByTestId("market-review-submit").click();
      const submitted = await reviewResponse;
      expect(submitted.ok()).toBeTruthy();
      const reviewPayload = (await submitted.json()) as ReviewPayload;
      const reviewId = reviewPayload.data?.review?.id;
      expect(reviewId).toBeTruthy();
      await expect(page.getByTestId("market-reviews")).toContainText(
        REVIEW_CONTENT,
        { timeout: 30_000 }
      );

      await page
        .getByTestId("market-detail-drawer")
        .locator(".el-drawer__close-btn")
        .click();
      await expect(page.getByTestId("market-detail-drawer")).toBeHidden();

      // ---- 评价审核：筛选 → 隐藏 → 恢复（保持可幂等复跑） ----
      await page.getByRole("tab", { name: "评价审核", exact: true }).click();
      await expect(page.getByTestId("market-reviews-panel")).toBeVisible();
      await page.getByTestId("market-reviews-package-input").fill(PACKAGE_ID);
      const listResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            "/api/xadmin/plugin-market/reviews" &&
          new URL(response.url()).searchParams.get("package_id") === PACKAGE_ID
      );
      await page.getByTestId("market-reviews-search").click();
      await listResponse;
      await expect(
        page.getByTestId(`market-review-moderate-${reviewId}`)
      ).toBeVisible();

      const hideResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/reviews/${reviewId}` &&
          response.request().method() === "PATCH"
      );
      await page.getByTestId(`market-review-moderate-${reviewId}`).click();
      await expect(page.locator(".el-message-box")).toBeVisible();
      await page.locator(".el-message-box__btns .el-button--primary").click();
      expect((await hideResponse).ok()).toBeTruthy();

      const restoreResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/reviews/${reviewId}` &&
          response.request().method() === "PATCH"
      );
      await page.getByTestId(`market-review-moderate-${reviewId}`).click();
      await expect(page.locator(".el-message-box")).toBeVisible();
      await page.locator(".el-message-box__btns .el-button--primary").click();
      expect((await restoreResponse).ok()).toBeTruthy();

      // ---- 清理：删除自建索引源（级联条目） ----
      await page.getByRole("tab", { name: "插件源", exact: true }).click();
      await expect(
        page.getByTestId(`market-source-delete-${sourceId}`)
      ).toBeVisible();
      const deleteResponse = page.waitForResponse(
        response =>
          new URL(response.url()).pathname ===
            `/api/xadmin/plugin-market/sources/${sourceId}` &&
          response.request().method() === "DELETE"
      );
      await page.getByTestId(`market-source-delete-${sourceId}`).click();
      await expect(page.locator(".el-message-box")).toBeVisible();
      await page.locator(".el-message-box__btns .el-button--primary").click();
      expect((await deleteResponse).ok()).toBeTruthy();
      await expect(
        page.getByTestId(`market-source-edit-${sourceId}`)
      ).toBeHidden();
      expect(pageErrors).toEqual([]);
    } finally {
      await closeServer(server);
    }
  });
});
