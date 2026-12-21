import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import {
  ElAlert,
  ElAvatar,
  ElButton,
  ElCard,
  ElCheckbox,
  ElDivider,
  ElEmpty,
  ElInput,
  ElOption,
  ElPagination,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTag
} from "element-plus";

const auth = vi.hoisted(() => ({ codes: [] as string[] }));
const api = vi.hoisted(() => ({ catalog: vi.fn() }));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => auth.codes.includes(code)
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: vi.fn() })
}));
vi.mock("@/api/system/pluginMarket", () => ({
  pluginMarketApi: api
}));

import MarketCatalog from "../MarketCatalog.vue";

const DetailStub = defineComponent({
  name: "MarketDetailDrawer",
  props: {
    modelValue: Boolean,
    packageId: String,
    sourceId: { type: Number, default: null }
  },
  emits: ["update:modelValue", "updated"],
  template:
    '<div data-testid="market-detail-stub" :data-open="String(modelValue)" :data-package="packageId" />'
});

const globalComponents = {
  ElAlert,
  ElAvatar,
  ElButton,
  ElCard,
  ElCheckbox,
  ElDivider,
  ElEmpty,
  ElInput,
  ElOption,
  ElPagination,
  ElSelect,
  ElTable,
  ElTableColumn,
  ElTag
};

const ok = (data: unknown) => ({ code: 1000, data });

const runtimeItem = {
  id: "runtime_a",
  name: "Runtime A",
  summary: "Summary A",
  latest_version: "1.2.0",
  author: "xadmin",
  license: "MIT",
  homepage: "",
  repository: "",
  icon: "",
  categories: ["runtime"],
  tags: ["example"],
  source_id: 1,
  source_name: "Official Source",
  source_type: "index",
  origin: "runtime",
  installed_version: "1.0.0",
  enabled: true,
  updatable: true,
  rating_avg: 4.5,
  rating_count: 2
};

const builtinItem = {
  id: "xadmin_ai",
  name: "AI 助手",
  summary: "AI builtin package",
  latest_version: "6.0.0",
  author: "xadmin",
  license: "MIT",
  homepage: "",
  repository: "",
  icon: "",
  categories: [],
  tags: [],
  source_id: null,
  source_name: "builtin",
  source_type: "builtin",
  origin: "builtin",
  installed_version: "6.0.0",
  enabled: true,
  updatable: false,
  rating_avg: null,
  rating_count: 0
};

const sourceSummary = {
  id: 1,
  name: "Official Source",
  source_type: "index",
  enabled: true,
  last_refreshed_at: "2026-12-21T10:00:00Z",
  last_error: ""
};

const mainPayload = {
  items: [runtimeItem],
  total: 25,
  page: 1,
  page_size: 20,
  sources: [sourceSummary],
  refreshing: false
};

const builtinPayload = {
  items: [builtinItem],
  total: 1,
  page: 1,
  page_size: 100,
  sources: [],
  refreshing: false
};

const mountCatalog = async () => {
  const wrapper = mount(MarketCatalog, {
    global: {
      components: globalComponents,
      stubs: { MarketDetailDrawer: DetailStub }
    }
  });
  await flushPromises();
  return wrapper;
};

const nonBuiltinCalls = () =>
  api.catalog.mock.calls
    .map(call => call[0] as Record<string, unknown>)
    .filter(query => query.origin !== "builtin");

beforeEach(() => {
  auth.codes = ["catalog:PluginMarket", "list:PluginMarketSource"];
  api.catalog
    .mockReset()
    .mockImplementation((query: Record<string, unknown>) =>
      Promise.resolve(
        ok(query.origin === "builtin" ? builtinPayload : mainPayload)
      )
    );
});

describe("MarketCatalog 市场目录", () => {
  it("加载目录与内置包，渲染卡片、评分、徽标与只读内置表", async () => {
    const wrapper = await mountCatalog();
    expect(api.catalog).toHaveBeenCalledTimes(2);
    const builtinCall = api.catalog.mock.calls
      .map(call => call[0] as Record<string, unknown>)
      .find(query => query.origin === "builtin");
    expect(builtinCall).toMatchObject({ page_size: 100, page: 1 });

    const text = wrapper.text();
    expect(text).toContain("Runtime A");
    expect(text).toContain("Summary A");
    expect(text).toContain("pluginMarket.badgeUpdatable");
    expect(text).toContain("pluginMarket.installedVersion");
    expect(text).toContain('pluginMarket.ratingCount:{"count":2}');
    expect(text).toContain("pluginMarket.totalSummary");
    expect(wrapper.find('[data-testid="market-pagination"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="market-builtin-table"]').exists()).toBe(
      true
    );
    expect(text).toContain("xadmin_ai");
    expect(text).toContain("pluginMarket.builtinStateEnabled");
  });

  it("搜索与本筛选重新请求目录并回到第一页", async () => {
    const wrapper = await mountCatalog();
    api.catalog.mockClear();
    const input = wrapper.find('[data-testid="market-search-input"]');
    await input.setValue("chat");
    await input.trigger("keyup.enter");
    await flushPromises();
    expect(nonBuiltinCalls().at(-1)).toMatchObject({
      q: "chat",
      page: 1
    });

    api.catalog.mockClear();
    await wrapper
      .find('[data-testid="market-updatable-filter"] input')
      .setValue(true);
    await flushPromises();
    expect(nonBuiltinCalls().at(-1)).toMatchObject({
      updatable: true,
      page: 1
    });
  });

  it("点击查看打开详情抽屉并传入插件 ID 与源 ID", async () => {
    const wrapper = await mountCatalog();
    const stub = wrapper.find('[data-testid="market-detail-stub"]');
    expect(stub.attributes("data-open")).toBe("false");
    await wrapper
      .find('[data-testid="market-view-runtime_a"]')
      .trigger("click");
    await flushPromises();
    expect(
      wrapper.find('[data-testid="market-detail-stub"]').attributes("data-open")
    ).toBe("true");
    expect(
      wrapper
        .find('[data-testid="market-detail-stub"]')
        .attributes("data-package")
    ).toBe("runtime_a");
  });

  it("空目录展示空态与前往插件源引导", async () => {
    api.catalog.mockImplementation((query: Record<string, unknown>) =>
      Promise.resolve(
        ok(
          query.origin === "builtin"
            ? { ...builtinPayload, items: [], total: 0 }
            : { ...mainPayload, items: [], total: 0 }
        )
      )
    );
    const wrapper = await mountCatalog();
    expect(wrapper.find('[data-testid="market-empty"]').exists()).toBe(true);
    expect(wrapper.text()).toContain("pluginMarket.emptyDesc");
    expect(wrapper.find('[data-testid="market-builtin-empty"]').exists()).toBe(
      true
    );
    await wrapper
      .find('[data-testid="market-empty-go-sources"]')
      .trigger("click");
    expect(wrapper.emitted("go-sources")).toHaveLength(1);
  });

  it("目录失败时展示 detail 与 problems 并可重试", async () => {
    api.catalog.mockImplementation((query: Record<string, unknown>) => {
      if (query.origin === "builtin") {
        return Promise.resolve(ok(builtinPayload));
      }
      return Promise.resolve({
        code: 1001,
        detail: "目录加载失败",
        data: {
          ok: false,
          problems: [{ code: "XADM-PKG-440", message: "source timeout" }]
        }
      });
    });
    const wrapper = await mountCatalog();
    const failure = wrapper.find('[data-testid="market-failure"]');
    expect(failure.exists()).toBe(true);
    expect(failure.text()).toContain("目录加载失败");
    expect(failure.text()).toContain("XADM-PKG-440");
    expect(failure.text()).toContain("source timeout");
    api.catalog.mockClear();
    await failure.find("button").trigger("click");
    await flushPromises();
    expect(api.catalog).toHaveBeenCalledTimes(2);
  });

  it("无 catalog 权限时不请求目录并展示无权限说明", async () => {
    auth.codes = ["list:PluginMarketSource"];
    const wrapper = await mountCatalog();
    expect(api.catalog).not.toHaveBeenCalled();
    expect(
      wrapper.find('[data-testid="market-catalog-denied"]').text()
    ).toContain("pluginMarket.noPermission");
  });
});
