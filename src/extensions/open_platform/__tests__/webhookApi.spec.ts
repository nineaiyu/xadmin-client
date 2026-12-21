import { describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({
  http: {
    request: requestMock,
    upload: vi.fn(),
    autoDownload: vi.fn(),
    download: vi.fn()
  }
}));

import {
  listWebhookRows,
  webhookDeliveryApi,
  webhookSubscriptionApi
} from "@/extensions/open_platform/api/task/webhook";

/**
 * Webhook 订阅与投递 API 契约测试（自 src/api/system/apiModules4.spec.ts 拆出，
 * 随开放平台扩展归属）：逐方法断言「方法 + URL + 载荷」。
 */

describe("webhook 订阅与投递", () => {
  it("events / test / retry", () => {
    webhookSubscriptionApi.events();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/task/webhooks/subscriptions/events",
      { params: {}, data: {} },
      {}
    );

    webhookSubscriptionApi.test("w1");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/task/webhooks/subscriptions/w1/test",
      { params: {}, data: {} },
      {}
    );

    webhookDeliveryApi.retry("d1");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/task/webhooks/deliveries/d1/retry",
      { params: {}, data: {} },
      {}
    );
  });

  it("listWebhookRows 拆包壳数据，空壳返回空数组", () => {
    expect(listWebhookRows({ data: { results: [{ pk: "1" }] } })).toEqual([
      { pk: "1" }
    ]);
    expect(listWebhookRows(null)).toEqual([]);
  });
});
