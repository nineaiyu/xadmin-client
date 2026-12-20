import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type {
  PreviewDataRuleGroup,
  RolePreviewResult
} from "@/api/types/permission-preview";

const state = vi.hoisted(() => ({
  preview: null as RolePreviewResult | null
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: { value: "zh-CN" }
  })
}));

vi.mock("@/components/RePermissionPreview", () => ({
  PREVIEW_FETCHERS: { role: vi.fn() },
  usePermissionPreview: () => ({ loading: false, data: state.preview }),
  RePermissionPreviewShell: {
    name: "RePermissionPreviewShell",
    props: {
      data: { type: Object, default: null },
      loading: { type: Boolean, default: false }
    },
    template: '<div class="shell-stub"><slot v-if="data" :data="data" /></div>'
  },
  PreviewDescriptions: {
    name: "PreviewDescriptions",
    template: '<div class="descriptions-stub"><slot /></div>'
  },
  PreviewDataRuleGroupItem: {
    name: "PreviewDataRuleGroupItem",
    props: { group: { type: Object, required: true } },
    template: '<div class="data-group-stub" :data-name="group.name" />'
  },
  PreviewFieldMatrix: {
    name: "PreviewFieldMatrix",
    template: '<div class="field-matrix-stub" />'
  },
  PreviewMenuTree: {
    name: "PreviewMenuTree",
    template: '<div class="menu-tree-stub" />'
  },
  PreviewStatusTag: {
    name: "PreviewStatusTag",
    template: '<span class="status-stub" />'
  },
  PreviewUsersTable: {
    name: "PreviewUsersTable",
    template: '<div class="users-stub" />'
  },
  toFieldMatrixEntries: () => []
}));

import RolePermissionPreview from "../RolePermissionPreview.vue";

const makeGroup = (pk: string, name: string): PreviewDataRuleGroup => ({
  pk,
  name,
  is_active: true,
  mode_type: 0,
  menus: [],
  menu_scoped: false,
  rules: [],
  rule_text: ""
});

const basePreview: RolePreviewResult = {
  role: { pk: "r1", name: "普通用户", code: "common", is_active: true },
  menu_tree: [],
  data_permissions: [
    makeGroup("dp1", "角色授权一"),
    makeGroup("dp2", "角色授权二")
  ],
  field_permissions: [],
  users: { total: 0, truncated: false, sample_limit: 10, list: [] }
};

const ElCollapseStub = {
  name: "ElCollapse",
  template: '<div class="collapse-stub"><slot /></div>'
};

const ElCollapseItemStub = {
  name: "ElCollapseItem",
  props: {
    title: { type: String, default: "" },
    name: { type: String, default: "" }
  },
  template:
    '<section class="collapse-item" :data-name="name">' +
    '<header class="collapse-title">{{ title }}<slot name="title" /></header>' +
    '<div class="collapse-body"><slot /></div></section>'
};

const ReEmptyStub = {
  name: "ReEmpty",
  props: { description: { type: String, default: "" } },
  template: '<div class="empty-stub" :data-desc="description" />'
};

const mountRolePreview = (preview: RolePreviewResult) => {
  state.preview = preview;
  return mount(RolePermissionPreview, {
    props: { row: { pk: "r1" } },
    global: {
      stubs: {
        "el-collapse": ElCollapseStub,
        "el-collapse-item": ElCollapseItemStub,
        "el-descriptions-item": {
          template: '<div class="desc-item"><slot /></div>'
        },
        ReEmpty: ReEmptyStub
      }
    }
  });
};

describe("RolePermissionPreview（角色数据权限区块）", () => {
  it("渲染 data_permissions 授权组列表与数量标题", () => {
    const wrapper = mountRolePreview(basePreview);
    const section = wrapper.find('.collapse-item[data-name="data"]');
    expect(section.exists()).toBe(true);
    expect(section.find(".collapse-title").text()).toBe(
      "permissionPreview.dataPermission（2）"
    );

    const groups = section.findAll(".data-group-stub");
    expect(groups.map(group => group.attributes("data-name"))).toEqual([
      "角色授权一",
      "角色授权二"
    ]);
    expect(section.find(".empty-stub").exists()).toBe(false);
  });

  it("无绑定时展示空状态而非列表", () => {
    const wrapper = mountRolePreview({
      ...basePreview,
      data_permissions: []
    });
    const section = wrapper.find('.collapse-item[data-name="data"]');
    expect(section.exists()).toBe(true);
    expect(section.find(".collapse-title").text()).toBe(
      "permissionPreview.dataPermission（0）"
    );
    expect(section.findAll(".data-group-stub")).toHaveLength(0);
    expect(section.find(".empty-stub").attributes("data-desc")).toBe(
      "permissionPreview.roleDataEmpty"
    );
  });
});
