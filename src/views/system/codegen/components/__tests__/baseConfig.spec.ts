import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key
  })
}));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/plugins/i18n", () => ({ transformI18n: (key: string) => key }));
vi.mock("@/api/system/menu", () => ({
  menuApi: {
    list: vi.fn().mockResolvedValue({ code: 1000, data: { results: [] } })
  }
}));
vi.mock("@/utils/fetchAllRows", () => ({
  fetchAllRows: vi.fn().mockResolvedValue({ code: 1000, data: { results: [] } })
}));

import BaseConfig from "../BaseConfig.vue";
import { defaultFormState } from "../../utils/payload";

const stubs = {
  "el-form": { template: "<form><slot /></form>" },
  "el-form-item": { template: "<div><slot /></div>" },
  "el-select": { template: "<div><slot /></div>" },
  "el-option": { template: "<div />" },
  "el-input": { template: "<input />" },
  "el-tree-select": { template: "<div />" },
  "el-alert": {
    props: ["title", "description"],
    template:
      "<div data-testid='stub-alert'>{{ title }} {{ description }}</div>"
  },
  ReIconPicker: { template: "<div />" }
};

function mountConfig(props: Record<string, unknown> = {}) {
  return mount(BaseConfig, {
    props: {
      modelValue: defaultFormState(),
      models: [],
      modelsLoading: false,
      planLoading: false,
      ...props
    },
    global: { stubs }
  });
}

describe("代码生成基础配置", () => {
  it("插件模型展示插件模式提示（含插件 id 与前端扩展目录）", () => {
    const wrapper = mountConfig({
      plugin: {
        id: "plugin_market",
        name: "插件市场",
        frontend: "plugin_market"
      }
    });
    const hint = wrapper.find('[data-testid="codegen-plugin-mode-hint"]');
    expect(hint.exists()).toBe(true);
    expect(hint.text()).toContain("codegen.pluginModeTitle");
    expect(hint.text()).toContain("plugin_market");
    expect(hint.text()).toContain("codegen.pluginModeHint");
  });

  it("宿主模型 / 空插件标记不展示插件模式提示", () => {
    const wrapper = mountConfig({ plugin: { id: "", name: "", frontend: "" } });
    expect(
      wrapper.find('[data-testid="codegen-plugin-mode-hint"]').exists()
    ).toBe(false);
  });
});
