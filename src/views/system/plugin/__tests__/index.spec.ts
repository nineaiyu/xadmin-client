import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElAlert,
  ElButton,
  ElCard,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
} from "element-plus";

const auth = vi.hoisted(() => ({ codes: [] as string[] }));
const routerPush = vi.hoisted(() => vi.fn());
const pluginApi = vi.hoisted(() => ({
  list: vi.fn(),
  health: vi.fn()
}));
const extensionApi = vi.hoisted(() => ({
  list: vi.fn(),
  install: vi.fn(),
  remove: vi.fn()
}));
const runtime = vi.hoisted(() => ({
  rescanRuntimeExtensions: vi.fn(),
  getRuntimeExtensionLoadStates: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => auth.codes.includes(code)
}));
vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush })
}));
vi.mock("@/api/system/pluginRuntime", () => ({
  pluginRuntimeApi: pluginApi
}));
vi.mock("@/api/system/extensionAdmin", () => ({
  extensionAdminApi: extensionApi
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/plugins/runtimeExtensions", () => runtime);

import SystemPlugin from "../index.vue";

const globalComponents = {
  ElAlert,
  ElButton,
  ElCard,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
};

const ok = (data: unknown) => ({ code: 1000, data });

const mountPage = async () => {
  const wrapper = mount(SystemPlugin, {
    global: { components: globalComponents }
  });
  await flushPromises();
  return wrapper;
};

const ALL_CODES = [
  "list:SystemPlugin",
  "health:SystemPlugin",
  "enable:SystemPlugin",
  "disable:SystemPlugin",
  "reload:SystemPlugin",
  "install:SystemPlugin",
  "upgrade:SystemPlugin",
  "list:ExtensionAdmin",
  "install:ExtensionAdmin",
  "remove:ExtensionAdmin"
];

beforeEach(() => {
  auth.codes = [...ALL_CODES];
  pluginApi.list.mockReset().mockResolvedValue(
    ok({
      ok: true,
      dir: "/tmp/plugins-runtime",
      order: [],
      plugins: [],
      problems: []
    })
  );
  pluginApi.health.mockReset().mockResolvedValue(
    ok({
      ok: true,
      root: "/tmp/plugins-runtime",
      watching: false,
      order: [],
      counts: { total: 0, available: 0, enabled: 0, errors: 0 },
      plugins: [],
      problems: [],
      manager: {}
    })
  );
  extensionApi.list.mockReset().mockResolvedValue(
    ok({
      ok: true,
      dir: "/tmp/extensions",
      count: 0,
      extensions: [],
      problems: []
    })
  );
  extensionApi.install.mockReset();
  extensionApi.remove.mockReset();
  runtime.rescanRuntimeExtensions
    .mockReset()
    .mockResolvedValue({ status: "idle", attempts: 0 });
  runtime.getRuntimeExtensionLoadStates.mockReset().mockReturnValue([]);
  routerPush.mockClear();
});

describe("SystemPlugin 插件管理页", () => {
  it("展示运行时插件与扩展管理两个区块，点击入口打开对应抽屉并加载数据", async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="system-plugin-page"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="plugin-runtime-card"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="extension-admin-card"]').exists()).toBe(
      true
    );

    await wrapper.find('[data-testid="plugin-runtime-open"]').trigger("click");
    await flushPromises();
    expect(pluginApi.list).toHaveBeenCalledTimes(1);
    expect(pluginApi.health).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="plugin-runtime-drawer"]').exists()).toBe(
      true
    );

    await wrapper.find('[data-testid="extension-admin-open"]').trigger("click");
    await flushPromises();
    expect(extensionApi.list).toHaveBeenCalledTimes(1);
    expect(
      wrapper.find('[data-testid="extension-admin-drawer"]').exists()
    ).toBe(true);
  });

  it("缺少 list 权限时不渲染打开入口并展示无权限提示", async () => {
    auth.codes = [];
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="plugin-runtime-open"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="plugin-list-denied"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="extension-admin-open"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="extension-list-denied"]').exists()).toBe(
      true
    );
    expect(pluginApi.list).not.toHaveBeenCalled();
    expect(extensionApi.list).not.toHaveBeenCalled();
  });

  it("仅具备部分权限时只展示对应区块的入口", async () => {
    auth.codes = ["list:ExtensionAdmin"];
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="plugin-runtime-open"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="plugin-list-denied"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="extension-admin-open"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="extension-list-denied"]').exists()).toBe(
      false
    );
  });

  it("具备插件市场目录权限时展示市场入口并跳转到市场页", async () => {
    auth.codes = [...ALL_CODES, "catalog:PluginMarket"];
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="plugin-market-card"]').exists()).toBe(
      true
    );
    await wrapper.find('[data-testid="plugin-market-open"]').trigger("click");
    expect(routerPush).toHaveBeenCalledWith("/system/plugin-market/index");
  });

  it("缺少市场目录权限时不展示市场入口", async () => {
    const wrapper = await mountPage();
    expect(wrapper.find('[data-testid="plugin-market-card"]').exists()).toBe(
      false
    );
  });
});
