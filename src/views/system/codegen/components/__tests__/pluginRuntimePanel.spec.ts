import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
} from "element-plus";

const auth = vi.hoisted(() => ({ codes: [] as string[] }));
const api = vi.hoisted(() => ({
  list: vi.fn(),
  health: vi.fn(),
  retrieve: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  reload: vi.fn(),
  install: vi.fn(),
  upgrade: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => auth.codes.includes(code)
}));
vi.mock("@/api/system/pluginRuntime", () => ({
  pluginRuntimeApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import PluginRuntimePanel from "../PluginRuntimePanel.vue";

const ALL_CODES = [
  "list:SystemCodeGen",
  "health:SystemCodeGen",
  "enable:SystemCodeGen",
  "disable:SystemCodeGen",
  "reload:SystemCodeGen",
  "install:SystemCodeGen",
  "upgrade:SystemCodeGen"
];

const listPayload = {
  ok: false,
  dir: "/tmp/plugins-runtime",
  order: ["acme_api", "beta_api"],
  plugins: [
    {
      id: "acme_api",
      version: "1.2.0",
      state: "discovered",
      enabled: false,
      desired_enabled: false,
      available: true,
      path: "/tmp/plugins-runtime/acme_api",
      error: ""
    },
    {
      id: "beta_api",
      version: "0.4.0",
      state: "enabled",
      enabled: true,
      desired_enabled: true,
      available: true,
      path: "/tmp/plugins-runtime/beta_api",
      error: ""
    }
  ],
  problems: [
    { code: "XADM-PKG-101", message: "bad manifest", path: "/tmp/broken" }
  ]
};

const healthPayload = {
  ok: false,
  root: "/tmp/plugins-runtime",
  watching: true,
  order: ["acme_api", "beta_api"],
  counts: { total: 2, available: 2, enabled: 1, errors: 0 },
  plugins: listPayload.plugins,
  problems: [{ code: "XADM-PKG-101", message: "bad manifest" }],
  manager: {}
};

const ok = (data: unknown) => ({ code: 1000, data });

const mountPanel = async () => {
  const wrapper = mount(PluginRuntimePanel, {
    global: {
      components: {
        ElAlert,
        ElButton,
        ElCheckbox,
        ElDrawer,
        ElTable,
        ElTableColumn,
        ElTag
      }
    }
  });
  wrapper.vm.open?.();
  await flushPromises();
  return wrapper;
};

const selectFile = async (
  wrapper: Awaited<ReturnType<typeof mountPanel>>,
  file: File,
  triggerTestId?: string
) => {
  if (triggerTestId) {
    await wrapper.find(`[data-testid="${triggerTestId}"]`).trigger("click");
  }
  const input = wrapper.find('[data-testid="plugin-file-input"]');
  Object.defineProperty(input.element, "files", {
    value: [file],
    configurable: true
  });
  await input.trigger("change");
  await flushPromises();
};

beforeEach(() => {
  auth.codes = [...ALL_CODES];
  api.list.mockReset().mockResolvedValue(ok(listPayload));
  api.health.mockReset().mockResolvedValue(ok(healthPayload));
  api.enable.mockReset().mockResolvedValue(ok({ ok: true }));
  api.disable.mockReset().mockResolvedValue(ok({ ok: true }));
  api.reload.mockReset().mockResolvedValue(ok({ ok: true }));
  vi.mocked(message).mockClear();
});

describe("PluginRuntimePanel 列表与健康展示", () => {
  it("打开后拉取列表与健康，渲染插件行、问题与健康摘要", async () => {
    const wrapper = mount(PluginRuntimePanel, {
      global: {
        components: {
          ElAlert,
          ElButton,
          ElCheckbox,
          ElDrawer,
          ElTable,
          ElTableColumn,
          ElTag
        }
      }
    });
    wrapper.vm.open?.();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="plugin-loading"]').exists()).toBe(true);

    await flushPromises();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.health).toHaveBeenCalledTimes(1);
    expect(wrapper.findAll(".el-table__row")).toHaveLength(2);
    const text = wrapper.text();
    expect(text).toContain("acme_api");
    expect(text).toContain("1.2.0");
    expect(text).toContain("XADM-PKG-101");
    expect(text).toContain("bad manifest");
    expect(text).toContain("/tmp/plugins-runtime");
    expect(text).toContain("codegen.pluginHealthBad");
    expect(text).toContain("codegen.pluginHealthTotal");
    expect(text).toContain("codegen.pluginWatchingOn");
    expect(wrapper.find('[data-testid="plugin-health-summary"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="plugin-order"]').text()).toContain(
      "acme_api → beta_api"
    );
  });

  it("刷新按钮重新拉取列表与健康", async () => {
    const wrapper = await mountPanel();
    api.list.mockClear();
    api.health.mockClear();
    await wrapper.find('[data-testid="plugin-refresh"]').trigger("click");
    await flushPromises();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.health).toHaveBeenCalledTimes(1);
  });

  it("空列表展示空态与无问题提示", async () => {
    api.list.mockResolvedValue(
      ok({ ok: true, dir: "/tmp/empty", order: [], plugins: [], problems: [] })
    );
    api.health.mockResolvedValue(
      ok({
        ...healthPayload,
        ok: true,
        counts: { total: 0, available: 0, enabled: 0, errors: 0 },
        plugins: [],
        problems: []
      })
    );
    const wrapper = await mountPanel();
    expect(wrapper.find('[data-testid="plugin-empty"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="plugin-problems-empty"]').exists()).toBe(
      true
    );
  });

  it("列表与健康失败时展示错误态", async () => {
    api.list.mockResolvedValue({
      code: 1001,
      detail: "插件列表不可用",
      data: null
    });
    api.health.mockRejectedValue(new Error("Network Error"));
    const wrapper = await mountPanel();
    expect(wrapper.find('[data-testid="plugin-load-error"]').text()).toContain(
      "插件列表不可用"
    );
    expect(
      wrapper.find('[data-testid="plugin-health-error"]').text()
    ).toContain("Network Error");
  });
});

describe("PluginRuntimePanel 权限门控", () => {
  it("无权限时不渲染操作/上传按钮与健康区", async () => {
    auth.codes = [];
    const wrapper = await mountPanel();
    expect(api.health).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="plugin-health-denied"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="plugin-install"]').exists()).toBe(false);
    expect(wrapper.find('[data-testid="plugin-upgrade"]').exists()).toBe(false);
    expect(
      wrapper.find('[data-testid="plugin-enable-acme_api"]').exists()
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="plugin-disable-beta_api"]').exists()
    ).toBe(false);
    expect(
      wrapper.find('[data-testid="plugin-reload-acme_api"]').exists()
    ).toBe(false);
  });

  it("仅有健康权限时展示健康区但仍无操作按钮", async () => {
    auth.codes = ["list:SystemCodeGen", "health:SystemCodeGen"];
    const wrapper = await mountPanel();
    expect(api.health).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="plugin-health-summary"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="plugin-health-denied"]').exists()).toBe(
      false
    );
    expect(
      wrapper.find('[data-testid="plugin-enable-acme_api"]').exists()
    ).toBe(false);
  });

  it("按启用态与权限码显示/禁用行操作按钮", async () => {
    const wrapper = await mountPanel();
    expect(wrapper.find('[data-testid="plugin-install"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="plugin-upgrade"]').exists()).toBe(true);
    expect(
      wrapper
        .find('[data-testid="plugin-enable-acme_api"]')
        .attributes("disabled")
    ).toBeUndefined();
    expect(
      wrapper
        .find('[data-testid="plugin-disable-acme_api"]')
        .attributes("disabled")
    ).toBeDefined();
    expect(
      wrapper
        .find('[data-testid="plugin-enable-beta_api"]')
        .attributes("disabled")
    ).toBeDefined();
    expect(
      wrapper
        .find('[data-testid="plugin-reload-beta_api"]')
        .attributes("disabled")
    ).toBeUndefined();
  });
});

describe("PluginRuntimePanel 启停与重载", () => {
  it("启用成功提示并刷新列表与健康", async () => {
    const wrapper = await mountPanel();
    api.list.mockClear();
    api.health.mockClear();
    await wrapper
      .find('[data-testid="plugin-enable-acme_api"]')
      .trigger("click");
    await flushPromises();
    expect(api.enable).toHaveBeenCalledWith("acme_api");
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("codegen.pluginEnabledOk"),
      { type: "success" }
    );
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(api.health).toHaveBeenCalledTimes(1);
  });

  it("禁用与重载调用对应端点", async () => {
    const wrapper = await mountPanel();
    await wrapper
      .find('[data-testid="plugin-disable-beta_api"]')
      .trigger("click");
    await flushPromises();
    expect(api.disable).toHaveBeenCalledWith("beta_api");
    await wrapper
      .find('[data-testid="plugin-reload-beta_api"]')
      .trigger("click");
    await flushPromises();
    expect(api.reload).toHaveBeenCalledWith("beta_api");
  });

  it("操作失败展示 detail 与 problems，且不刷新", async () => {
    api.enable.mockResolvedValue({
      code: 1001,
      detail: "依赖缺失",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-103", message: "missing dependency" }]
      }
    });
    const wrapper = await mountPanel();
    api.list.mockClear();
    await wrapper
      .find('[data-testid="plugin-enable-acme_api"]')
      .trigger("click");
    await flushPromises();
    expect(message).toHaveBeenCalledTimes(1);
    expect(message).toHaveBeenCalledWith("依赖缺失", { type: "error" });
    const failure = wrapper.find('[data-testid="plugin-failure"]');
    expect(failure.exists()).toBe(true);
    expect(failure.text()).toContain("XADM-PKG-103");
    expect(failure.text()).toContain("missing dependency");
    expect(api.list).not.toHaveBeenCalled();
  });
});

describe("PluginRuntimePanel 上传安装与升级", () => {
  it("安装提交 enable/force 选项并提示成功", async () => {
    api.install.mockResolvedValue(
      ok({
        ok: true,
        action: "install",
        package_id: "acme_api",
        version: "0.3.0"
      })
    );
    const wrapper = await mountPanel();
    await wrapper
      .find('[data-testid="plugin-install-enable"] input')
      .setValue(true);
    api.list.mockClear();
    await selectFile(
      wrapper,
      new File(["pkg"], "acme.xadminpkg"),
      "plugin-install"
    );
    expect(api.install).toHaveBeenCalledTimes(1);
    const [file, options] = api.install.mock.calls.at(-1)!;
    expect((file as File).name).toBe("acme.xadminpkg");
    expect(options).toEqual({ enable: true, force: false });
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("codegen.pluginInstalledOk"),
      { type: "success" }
    );
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("升级调用 upgrade 端点并提示成功", async () => {
    api.upgrade.mockResolvedValue(
      ok({
        ok: true,
        action: "upgrade",
        package_id: "acme_api",
        version: "0.4.0"
      })
    );
    const wrapper = await mountPanel();
    await selectFile(
      wrapper,
      new File(["pkg"], "acme.xadminpkg"),
      "plugin-upgrade"
    );
    expect(api.upgrade).toHaveBeenCalledTimes(1);
    expect(api.install).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("codegen.pluginUpgradedOk"),
      { type: "success" }
    );
  });

  it("非 .xadminpkg 文件给出告警且不发请求", async () => {
    const wrapper = await mountPanel();
    await selectFile(wrapper, new File(["x"], "notes.txt"), "plugin-install");
    expect(api.install).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith("codegen.pluginFileInvalid", {
      type: "warning"
    });
  });

  it("上传失败展示 detail 与 problems", async () => {
    api.install.mockResolvedValue({
      code: 1001,
      detail: "归档损坏",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-401", message: "bad archive" }]
      }
    });
    const wrapper = await mountPanel();
    api.list.mockClear();
    await selectFile(
      wrapper,
      new File(["pkg"], "acme.xadminpkg"),
      "plugin-install"
    );
    expect(message).toHaveBeenCalledTimes(1);
    expect(message).toHaveBeenCalledWith("归档损坏", { type: "error" });
    const failure = wrapper.find('[data-testid="plugin-failure"]');
    expect(failure.text()).toContain("XADM-PKG-401");
    expect(failure.text()).toContain("bad archive");
    expect(api.list).not.toHaveBeenCalled();
  });
});
