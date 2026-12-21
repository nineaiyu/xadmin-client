import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ElAlert, ElButton, ElCheckbox, ElInput, ElTag } from "element-plus";

const api = vi.hoisted(() => ({
  retrieve: vi.fn(),
  listGrants: vi.fn(),
  setGrants: vi.fn()
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}:${JSON.stringify(args)}` : key
  })
}));
vi.mock("@/api/system/pluginRuntime", () => ({
  pluginRuntimeApi: api
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { message } from "@/utils/message";
import PluginGrantsDialog from "../PluginGrantsDialog.vue";

const ElDialogStub = {
  name: "ElDialog",
  props: { modelValue: Boolean, title: String },
  emits: ["update:modelValue"],
  template: `
    <div class="dialog-stub">
      <slot />
      <slot name="footer" />
    </div>
  `
};

const ok = (data: unknown) => ({ code: 1000, data });

const mountDialog = (props: Record<string, unknown> = {}) =>
  mount(PluginGrantsDialog, {
    props: {
      modelValue: true,
      pluginId: "acme_plugin",
      pluginName: "Acme",
      canUpdate: true,
      ...props
    },
    global: {
      components: {
        ElAlert,
        ElButton,
        ElCheckbox,
        ElInput,
        ElTag,
        ElDialog: ElDialogStub
      }
    }
  });

beforeEach(() => {
  api.retrieve.mockReset().mockResolvedValue(
    ok({
      ok: true,
      id: "acme_plugin",
      manifest: { permissions: ["extension.register", "data.read"] }
    })
  );
  api.listGrants.mockReset().mockResolvedValue(
    ok({
      ok: true,
      package_id: "acme_plugin",
      grants: [
        {
          permission: "extension.register",
          granted_by: "admin",
          reason: "initial"
        }
      ],
      problems: []
    })
  );
  api.setGrants.mockReset().mockResolvedValue(
    ok({
      ok: true,
      package_id: "acme_plugin",
      grants: [
        { permission: "extension.register" },
        { permission: "data.read" },
        { permission: "net.outbound" }
      ],
      problems: []
    })
  );
  vi.mocked(message).mockClear();
});

describe("PluginGrantsDialog 授权管理", () => {
  it("加载清单权限与当前授权，勾选 / 自定义新增后整体保存", async () => {
    const wrapper = mountDialog();
    await flushPromises();
    expect(api.retrieve).toHaveBeenCalledWith("acme_plugin");
    expect(api.listGrants).toHaveBeenCalledWith("acme_plugin");
    expect(wrapper.text()).toContain("extension.register");
    expect(wrapper.text()).toContain("data.read");

    await wrapper
      .find('[data-testid="plugin-grants-item-extension.register"] input')
      .setValue(false);
    await wrapper
      .find('[data-testid="plugin-grants-item-data.read"] input')
      .setValue(true);
    await wrapper
      .find('[data-testid="plugin-grants-custom-input"]')
      .setValue(" net.outbound ");
    await wrapper.find('[data-testid="plugin-grants-add"]').trigger("click");
    await wrapper
      .find('[data-testid="plugin-grants-reason"]')
      .setValue("review");
    await wrapper.find('[data-testid="plugin-grants-save"]').trigger("click");
    await flushPromises();

    expect(api.setGrants).toHaveBeenCalledWith(
      "acme_plugin",
      ["data.read", "net.outbound"],
      "review"
    );
    expect(wrapper.emitted("saved")).toHaveLength(1);
    expect(message).toHaveBeenCalledWith("codegen.pluginGrantsSaved", {
      type: "success"
    });
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([false]);
  });

  it("拒绝通配 * 授权并保持已有勾选", async () => {
    const wrapper = mountDialog();
    await flushPromises();
    await wrapper
      .find('[data-testid="plugin-grants-custom-input"]')
      .setValue("*");
    await wrapper.find('[data-testid="plugin-grants-add"]').trigger("click");
    await flushPromises();
    expect(wrapper.text()).toContain("codegen.pluginGrantsWildcardDenied");
    expect(api.setGrants).not.toHaveBeenCalled();
  });

  it("缺少更新权限时只读展示且不渲染保存按钮", async () => {
    const wrapper = mountDialog({ canUpdate: false });
    await flushPromises();
    expect(
      wrapper.find('[data-testid="plugin-grants-readonly"]').exists()
    ).toBe(true);
    expect(wrapper.find('[data-testid="plugin-grants-save"]').exists()).toBe(
      false
    );
  });
});
