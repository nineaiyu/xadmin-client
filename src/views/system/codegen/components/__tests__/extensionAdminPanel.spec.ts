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
  install: vi.fn(),
  remove: vi.fn()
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
vi.mock("@/api/system/extensionAdmin", () => ({
  extensionAdminApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import ExtensionAdminPanel from "../ExtensionAdminPanel.vue";

const ALL_CODES = [
  "list:ExtensionAdmin",
  "install:ExtensionAdmin",
  "remove:ExtensionAdmin"
];

const globalComponents = {
  ElAlert,
  ElButton,
  ElCheckbox,
  ElDrawer,
  ElTable,
  ElTableColumn,
  ElTag
};

const listPayload = {
  ok: true,
  dir: "/tmp/extensions",
  count: 2,
  extensions: [
    {
      id: "acme_ext",
      version: "1.0.0",
      path: "/tmp/extensions/acme_ext/1.0.0",
      manifest_path: "/tmp/extensions/acme_ext/1.0.0/xadmin-extension.json",
      layout: "versioned",
      trust: "trusted",
      trusted: true,
      signed: true
    },
    {
      id: "beta_ext",
      version: "0.2.0",
      path: "/tmp/extensions/beta_ext",
      manifest_path: "/tmp/extensions/beta_ext/xadmin-extension.json",
      layout: "flat",
      trust: "unsigned",
      trusted: true,
      signed: false
    }
  ],
  problems: [
    { code: "XADM-PKG-101", message: "stale manifest", path: "/tmp/broken" }
  ]
};

const ok = (data: unknown) => ({ code: 1000, data });

const mountPanel = async () => {
  const wrapper = mount(ExtensionAdminPanel, {
    global: { components: globalComponents }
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
  const input = wrapper.find('[data-testid="extension-file-input"]');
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
  api.install.mockReset();
  api.remove.mockReset();
  vi.mocked(message).mockClear();
});

describe("ExtensionAdminPanel 列表展示", () => {
  it("打开后拉取列表，渲染扩展行、目录与问题", async () => {
    const wrapper = mount(ExtensionAdminPanel, {
      global: { components: globalComponents }
    });
    wrapper.vm.open?.();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="extension-loading"]').exists()).toBe(
      true
    );

    await flushPromises();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(wrapper.findAll(".el-table__row")).toHaveLength(2);
    const text = wrapper.text();
    expect(text).toContain("acme_ext");
    expect(text).toContain("1.0.0");
    expect(text).toContain("beta_ext");
    expect(text).toContain("versioned");
    expect(text).toContain("codegen.extensionTrustTrusted");
    expect(text).toContain("codegen.extensionSignedYes");
    expect(text).toContain("codegen.extensionTrustUnsigned");
    expect(text).toContain("codegen.extensionSignedNo");
    expect(text).toContain("XADM-PKG-101");
    expect(text).toContain("stale manifest");
    expect(wrapper.find('[data-testid="extension-dir"]').text()).toContain(
      "/tmp/extensions"
    );
  });

  it("刷新按钮重新拉取列表", async () => {
    const wrapper = await mountPanel();
    api.list.mockClear();
    await wrapper.find('[data-testid="extension-refresh"]').trigger("click");
    await flushPromises();
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("空列表展示空态与无问题提示", async () => {
    api.list.mockResolvedValue(
      ok({
        ok: true,
        dir: "/tmp/empty",
        count: 0,
        extensions: [],
        problems: []
      })
    );
    const wrapper = await mountPanel();
    expect(wrapper.find('[data-testid="extension-empty"]').exists()).toBe(true);
    expect(
      wrapper.find('[data-testid="extension-problems-empty"]').exists()
    ).toBe(true);
  });

  it("列表失败时合并展示 detail 与 problems", async () => {
    api.list.mockResolvedValue({
      code: 1001,
      detail: "扩展目录不可用",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-301", message: "dir missing" }]
      }
    });
    const wrapper = await mountPanel();
    const alert = wrapper.find('[data-testid="extension-load-error"]');
    expect(alert.text()).toContain("扩展目录不可用");
    expect(alert.text()).toContain("XADM-PKG-301");
    expect(alert.text()).toContain("dir missing");
  });

  it("列表请求异常时展示归一化错误", async () => {
    api.list.mockRejectedValue(new Error("Network Error"));
    const wrapper = await mountPanel();
    expect(
      wrapper.find('[data-testid="extension-load-error"]').text()
    ).toContain("Network Error");
  });
});

describe("ExtensionAdminPanel 权限门控", () => {
  it("无 list 权限时不加载列表并展示无权限提示", async () => {
    auth.codes = [];
    const wrapper = await mountPanel();
    expect(api.list).not.toHaveBeenCalled();
    expect(wrapper.find('[data-testid="extension-denied"]').exists()).toBe(
      true
    );
    expect(wrapper.find('[data-testid="extension-install"]').exists()).toBe(
      false
    );
    expect(wrapper.find('[data-testid="extension-table"]').exists()).toBe(
      false
    );
  });

  it("仅 list 权限时展示列表但隐藏安装与移除操作", async () => {
    auth.codes = ["list:ExtensionAdmin"];
    const wrapper = await mountPanel();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(wrapper.find('[data-testid="extension-table"]').exists()).toBe(true);
    expect(wrapper.find('[data-testid="extension-install"]').exists()).toBe(
      false
    );
    expect(
      wrapper.find('[data-testid="extension-remove-acme_ext-1.0.0"]').exists()
    ).toBe(false);
  });

  it("具备权限时展示安装与移除操作", async () => {
    const wrapper = await mountPanel();
    expect(wrapper.find('[data-testid="extension-install"]').exists()).toBe(
      true
    );
    expect(
      wrapper.find('[data-testid="extension-install-force"]').exists()
    ).toBe(true);
    expect(
      wrapper.find('[data-testid="extension-remove-acme_ext-1.0.0"]').exists()
    ).toBe(true);
  });
});

describe("ExtensionAdminPanel 上传安装", () => {
  it("提交 force 选项并提示成功且刷新列表", async () => {
    api.install.mockResolvedValue(
      ok({
        ok: true,
        action: "install",
        id: "acme_ext",
        version: "1.1.0",
        path: "/tmp/extensions/acme_ext/1.1.0",
        manifest_path: "",
        dir: "/tmp/extensions",
        trust: "trusted",
        signed: true,
        policy: "signed-only",
        warnings: [],
        problems: []
      })
    );
    const wrapper = await mountPanel();
    await wrapper
      .find('[data-testid="extension-install-force"] input')
      .setValue(true);
    api.list.mockClear();
    await selectFile(
      wrapper,
      new File(["zip"], "acme.zip"),
      "extension-install"
    );
    expect(api.install).toHaveBeenCalledTimes(1);
    const [file, options] = api.install.mock.calls.at(-1)!;
    expect((file as File).name).toBe("acme.zip");
    expect(options).toEqual({ force: true });
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("codegen.extensionInstalledOk"),
      { type: "success" }
    );
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("非 .zip 文件给出告警且不发请求", async () => {
    const wrapper = await mountPanel();
    await selectFile(
      wrapper,
      new File(["x"], "notes.txt"),
      "extension-install"
    );
    expect(api.install).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith("codegen.extensionFileInvalid", {
      type: "warning"
    });
  });

  it("上传失败展示 detail 与 problems 且不刷新", async () => {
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
      new File(["zip"], "acme.zip"),
      "extension-install"
    );
    expect(message).toHaveBeenCalledTimes(1);
    expect(message).toHaveBeenCalledWith("归档损坏", { type: "error" });
    const failure = wrapper.find('[data-testid="extension-failure"]');
    expect(failure.exists()).toBe(true);
    expect(failure.text()).toContain("XADM-PKG-401");
    expect(failure.text()).toContain("bad archive");
    expect(api.list).not.toHaveBeenCalled();
  });
});

describe("ExtensionAdminPanel 移除扩展", () => {
  it("移除成功提示并刷新列表", async () => {
    api.remove.mockResolvedValue(
      ok({
        ok: true,
        action: "remove",
        id: "acme_ext",
        version: "1.0.0",
        path: "/tmp/extensions/acme_ext/1.0.0",
        removed: ["/tmp/extensions/acme_ext/1.0.0"],
        dir: "/tmp/extensions",
        problems: []
      })
    );
    const wrapper = await mountPanel();
    api.list.mockClear();
    await wrapper
      .find('[data-testid="extension-remove-acme_ext-1.0.0"]')
      .trigger("click");
    await flushPromises();
    expect(api.remove).toHaveBeenCalledWith("acme_ext", "1.0.0");
    expect(message).toHaveBeenCalledWith(
      expect.stringContaining("codegen.extensionRemovedOk"),
      { type: "success" }
    );
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("移除失败展示 detail 与 problems 且不刷新", async () => {
    api.remove.mockResolvedValue({
      code: 1001,
      detail: "扩展不存在",
      data: {
        ok: false,
        problems: [{ code: "XADM-PKG-301", message: "not found" }]
      }
    });
    const wrapper = await mountPanel();
    api.list.mockClear();
    await wrapper
      .find('[data-testid="extension-remove-acme_ext-1.0.0"]')
      .trigger("click");
    await flushPromises();
    expect(message).toHaveBeenCalledWith("扩展不存在", { type: "error" });
    const failure = wrapper.find('[data-testid="extension-failure"]');
    expect(failure.text()).toContain("XADM-PKG-301");
    expect(failure.text()).toContain("not found");
    expect(api.list).not.toHaveBeenCalled();
  });
});
