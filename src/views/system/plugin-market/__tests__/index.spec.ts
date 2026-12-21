import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { ElAlert, ElButton, ElTabPane, ElTabs } from "element-plus";

const auth = vi.hoisted(() => ({ codes: [] as string[] }));
const routeQuery = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const routerPush = vi.hoisted(() => vi.fn());

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => auth.codes.includes(code)
}));
vi.mock("vue-router", () => ({
  useRoute: () => ({ query: routeQuery.value }),
  useRouter: () => ({ push: routerPush })
}));

import PluginMarket from "../index.vue";

const CatalogStub = defineComponent({
  name: "MarketCatalog",
  template: '<div data-testid="stub-catalog" />'
});
const SourcesStub = defineComponent({
  name: "MarketSourcesPanel",
  template: '<div data-testid="stub-sources" />'
});
const ReviewsStub = defineComponent({
  name: "MarketReviewsPanel",
  template: '<div data-testid="stub-reviews" />'
});

const ALL_CODES = [
  "catalog:PluginMarket",
  "list:PluginMarketSource",
  "list:PluginMarketReview"
];

const mountPage = async () => {
  const wrapper = mount(PluginMarket, {
    global: {
      components: { ElAlert, ElButton, ElTabs, ElTabPane },
      stubs: {
        MarketCatalog: CatalogStub,
        MarketSourcesPanel: SourcesStub,
        MarketReviewsPanel: ReviewsStub
      }
    }
  });
  await flushPromises();
  return wrapper;
};

beforeEach(() => {
  auth.codes = [...ALL_CODES];
  routeQuery.value = {};
  routerPush.mockClear();
});

describe("PluginMarket 插件市场页", () => {
  it("默认展示市场页签与页面标题说明", async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="plugin-market-page"]').exists()).toBe(
      true
    );
    expect(wrapper.text()).toContain("pluginMarket.title");
    expect(wrapper.text()).toContain("pluginMarket.description");
    expect(wrapper.text()).toContain("pluginMarket.tabMarket");
    expect(wrapper.text()).toContain("pluginMarket.tabSources");
    expect(wrapper.text()).toContain("pluginMarket.tabReviews");
    expect(wrapper.find('[data-testid="stub-catalog"]').exists()).toBe(true);
  });

  it("仅具备插件源权限时默认落到插件源页签并隐藏市场页签", async () => {
    auth.codes = ["list:PluginMarketSource"];
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="stub-sources"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="stub-catalog"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain("pluginMarket.tabMarket");
    expect(wrapper.text()).not.toContain("pluginMarket.tabReviews");
  });

  it("可通过 URL query 直达评价审核页签", async () => {
    routeQuery.value = { tab: "reviews" };
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="stub-reviews"]').exists()).toBe(true);
  });

  it("无任何查看权限时展示说明与无权限提示，不渲染页签", async () => {
    auth.codes = [];
    const wrapper = await mountPage();
    const denied = wrapper.find('[data-testid="plugin-market-denied"]');
    expect(denied.exists()).toBe(true);
    expect(denied.text()).toContain("pluginMarket.noPermission");
    expect(wrapper.find('[data-testid="plugin-market-tabs"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="stub-catalog"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="stub-sources"]').exists()).toBe(false);
  });

  it("具备系统插件列表权限时展示插件管理入口并跳转", async () => {
    auth.codes = [...ALL_CODES, "list:SystemPlugin"];
    const wrapper = await mountPage();
    expect(
      wrapper.find('[data-testid="plugin-market-go-manager"]').exists()
    ).toBe(true);
    await wrapper
      .find('[data-testid="plugin-market-go-manager"]')
      .trigger("click");
    expect(routerPush).toHaveBeenCalledWith("/system/plugin/index");
  });

  it("缺少系统插件列表权限时不展示插件管理入口", async () => {
    const wrapper = await mountPage();
    expect(
      wrapper.find('[data-testid="plugin-market-go-manager"]').exists()
    ).toBe(false);
  });
});
