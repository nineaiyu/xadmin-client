import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ElAlert, ElButton, ElInput } from "element-plus";

const api = vi.hoisted(() => ({ submitReview: vi.fn() }));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/api/system/pluginMarket", () => ({
  pluginMarketApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import MarketReviewPanel from "../MarketReviewPanel.vue";

const ok = (data: unknown) => ({ code: 1000, data });

const reviews = {
  average: 4.5,
  count: 2,
  items: [
    {
      id: 1,
      user_name: "alice",
      rating: 5,
      content: "很好用",
      created_at: "2026-12-20T10:00:00Z"
    }
  ]
};

const mountPanel = (props: Record<string, unknown> = {}) =>
  mount(MarketReviewPanel, {
    props: {
      packageId: "acme_plugin",
      reviews,
      canReview: true,
      ...props
    },
    global: { components: { ElAlert, ElButton, ElInput } }
  });

beforeEach(() => {
  api.submitReview.mockReset();
  vi.mocked(message).mockClear();
});

describe("MarketReviewPanel 评价表单", () => {
  it("展示评价概览与列表，未选评分时阻止提交", async () => {
    const wrapper = mountPanel();
    expect(wrapper.text()).toContain("pluginMarket.reviewsAverage");
    expect(wrapper.text()).toContain("4.5");
    expect(wrapper.text()).toContain('pluginMarket.reviewsCount:{"count":2}');
    expect(wrapper.text()).toContain("alice");
    expect(wrapper.text()).toContain("很好用");

    await wrapper.find('[data-testid="market-review-submit"]').trigger("click");
    await flushPromises();
    expect(api.submitReview).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="market-review-error"]').text()).toBe(
      "pluginMarket.reviewRatingRequired"
    );
    expect(message).toHaveBeenCalledWith("pluginMarket.reviewRatingRequired", {
      type: "warning"
    });
  });

  it("选择评分并填写内容后提交，成功后清空并通知刷新", async () => {
    api.submitReview.mockResolvedValue(
      ok({
        ok: true,
        review: {
          id: 2,
          user_name: "me",
          rating: 4,
          content: "不错",
          created_at: ""
        }
      })
    );
    const wrapper = mountPanel();
    await wrapper.find('[data-testid="market-review-star-4"]').trigger("click");
    await wrapper
      .find('[data-testid="market-review-content"]')
      .setValue(" 不错 ");
    await wrapper.find('[data-testid="market-review-submit"]').trigger("click");
    await flushPromises();
    expect(api.submitReview).toHaveBeenCalledWith("acme_plugin", {
      rating: 4,
      content: "不错"
    });
    expect(message).toHaveBeenCalledWith("pluginMarket.reviewSubmitOk", {
      type: "success"
    });
    expect(wrapper.emitted("submitted")).toHaveLength(1);
  });

  it("提交失败展示 detail 与 problems", async () => {
    api.submitReview.mockResolvedValue({
      code: 1001,
      detail: "评价过于频繁",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-446", message: "rate limited" }]
      }
    });
    const wrapper = mountPanel();
    await wrapper.find('[data-testid="market-review-star-5"]').trigger("click");
    await wrapper.find('[data-testid="market-review-submit"]').trigger("click");
    await flushPromises();
    expect(message).toHaveBeenCalledWith("评价过于频繁", { type: "error" });
    expect(wrapper.text()).toContain("XADM-PKG-446");
    expect(wrapper.text()).toContain("rate limited");
    expect(wrapper.emitted("submitted")).toBeUndefined();
  });

  it("无 review 权限时不渲染表单并展示无权限提示", () => {
    const wrapper = mountPanel({ canReview: false });
    expect(wrapper.find('[data-testid="market-review-denied"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="market-review-form"]').exists()).toBe(
      false
    );
  });
});
