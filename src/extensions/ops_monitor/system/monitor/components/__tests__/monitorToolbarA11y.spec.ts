import { mount } from "@vue/test-utils";
import { ElSwitch } from "element-plus";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", async importOriginal => ({
  ...(await importOriginal<typeof import("vue-i18n")>()),
  useI18n: () => ({ t: (key: string) => key })
}));

import MonitorToolbar from "../MonitorToolbar.vue";

const mountToolbar = () =>
  mount(MonitorToolbar, {
    props: {
      wsConnected: true,
      autoRefresh: true,
      loading: false,
      exporting: false,
      canExport: false
    },
    global: {
      // 真实 el-switch：断言落在内层 role=switch 的真实控件上，而非包装节点
      components: { ElSwitch },
      stubs: {
        "el-card": { template: "<div><slot /></div>" },
        "el-tag": { template: "<span><slot /></span>" },
        "el-button": { template: "<button><slot /></button>" },
        "el-icon": { template: "<i><slot /></i>" },
        "el-dropdown": {
          template: "<div><slot /><slot name='dropdown' /></div>"
        },
        "el-dropdown-menu": { template: "<div><slot /></div>" },
        "el-dropdown-item": { template: "<div><slot /></div>" }
      }
    }
  });

describe("监控工具条开关的可访问名", () => {
  it("自动刷新开关的 aria-label 是业务字段名", () => {
    const input = mountToolbar().find("input.el-switch__input");

    expect(input.exists()).toBe(true);
    expect(input.attributes("aria-label")).toBe("systemMonitor.autoRefresh");
  });
});
