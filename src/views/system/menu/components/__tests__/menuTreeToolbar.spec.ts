import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/RePlusPage", () => ({
  ReRecycleBin: { name: "ReRecycleBin", template: "<div />" }
}));
vi.mock("@/api/system/menu", () => ({ menuApi: { list: vi.fn() } }));

import MenuTreeToolbar from "../MenuTreeToolbar.vue";

const stubs = {
  "el-input": {
    template: "<div><slot name='prefix' /><slot name='suffix' /></div>"
  },
  "el-select": { template: "<div><slot /></div>" },
  "el-option": { template: "<div />" },
  "el-button": { template: "<button><slot /></button>" },
  "el-tooltip": { template: "<div><slot /></div>" },
  "el-tag": { template: "<span><slot /></span>" },
  "el-dropdown": { template: "<div><slot /><slot name='dropdown' /></div>" },
  "el-dropdown-menu": { template: "<div><slot /></div>" },
  "el-dropdown-item": { template: "<div><slot /></div>" },
  "el-icon": { template: "<i><slot /></i>" },
  IconifyIconOffline: { template: "<i />" }
};

function mountToolbar(props: Record<string, unknown> = {}) {
  return mount(MenuTreeToolbar, {
    props,
    global: { stubs }
  });
}

describe("菜单树工具栏拆分后的分区与权限显隐", () => {
  it("定位区始终渲染，操作区按权限点隐藏入口", () => {
    const wrapper = mountToolbar();
    expect(wrapper.find(".menu-toolbar__locate").exists()).toBe(true);
    expect(wrapper.find(".menu-toolbar__actions").exists()).toBe(true);
    expect(wrapper.text()).not.toContain("buttons.add");
    expect(wrapper.text()).not.toContain("systemMenu.addPermissions");
    expect(wrapper.text()).not.toContain("systemMenu.permissionAudit.button");
  });

  it("有 create 权限时出现新增按钮", () => {
    const wrapper = mountToolbar({ auth: { create: true } });
    expect(wrapper.text()).toContain("buttons.add");
  });

  it("批量操作条只在多选模式下渲染，并按各自权限点显隐", () => {
    const single = mountToolbar({ auth: { batchUpdate: true } });
    expect(single.find(".menu-batchbar").exists()).toBe(false);

    const denied = mountToolbar({ multiMode: true, checkedCount: 1 });
    expect(denied.find(".menu-batchbar").exists()).toBe(true);
    expect(denied.text()).not.toContain("systemMenu.action.batchEnable");
    expect(denied.text()).not.toContain("buttons.batchDestroy");

    const granted = mountToolbar({
      multiMode: true,
      checkedCount: 1,
      auth: { batchUpdate: true, batchDestroy: true }
    });
    expect(granted.text()).toContain("systemMenu.action.batchEnable");
    expect(granted.text()).toContain("buttons.batchDestroy");
  });
});
