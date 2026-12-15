import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ auths: [] as string[] }));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => state.auths.includes(code)
}));

import CodegenActionBar from "../CodegenActionBar.vue";

const stubs = {
  "el-form-item": { template: "<div><slot /></div>" },
  "el-button": { template: "<button><slot /></button>" },
  "el-checkbox": { template: "<div><slot /></div>" },
  "el-alert": {
    props: ["title", "description"],
    template: "<div>{{ title }} {{ description }}</div>"
  }
};

function mountBar(props: Record<string, unknown> = {}) {
  return mount(CodegenActionBar, {
    props: { mode: "single", ...props },
    global: { stubs }
  });
}

describe("代码生成动作条", () => {
  it("无预览/下载权限点时不渲染对应按钮", () => {
    state.auths = [];
    const wrapper = mountBar();
    expect(wrapper.text()).not.toContain("codegen.preview");
    expect(wrapper.text()).not.toContain("codegen.download");
  });

  it("有权限点时按条件禁用，并把点击事件上抛", async () => {
    state.auths = ["preview:SystemCodeGen", "download:SystemCodeGen"];
    const wrapper = mountBar({ canPreview: true, canDownload: true });
    const buttons = wrapper.findAll("button");
    expect(buttons).toHaveLength(2);
    await buttons[0].trigger("click");
    await buttons[1].trigger("click");
    expect(wrapper.emitted("preview")).toHaveLength(1);
    expect(wrapper.emitted("download")).toHaveLength(1);
  });

  it("批量模式只保留下载入口，并展示下载失败原因", () => {
    state.auths = ["preview:SystemCodeGen", "download:SystemCodeGen"];
    const wrapper = mountBar({
      mode: "batch",
      canDownload: true,
      downloadError: "服务不可用"
    });
    expect(wrapper.text()).toContain("codegen.batchDownload");
    expect(wrapper.text()).not.toContain("codegen.preview");
    expect(wrapper.text()).toContain("codegen.downloadFailed");
    expect(wrapper.text()).toContain("服务不可用");
  });
});
