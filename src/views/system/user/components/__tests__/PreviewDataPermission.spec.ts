import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
    locale: { value: "zh-CN" }
  })
}));

import PreviewDataPermission from "../preview/PreviewDataPermission.vue";
import type {
  PreviewDataPermissions,
  PreviewDataRuleGroup
} from "@/api/types/permission-preview";

const rule = {
  table: "system_userinfo",
  table_label: "用户",
  field: "dept",
  field_label: "部门",
  type: "dept",
  type_text: "本部门",
  match: "in",
  match_text: "等于",
  value: [],
  value_text: "研发部",
  exclude: false
};

const makeGroup = (pk: string, name: string): PreviewDataRuleGroup => ({
  pk,
  name,
  is_active: true,
  mode_type: 0,
  menus: [],
  menu_scoped: false,
  rules: [rule],
  rule_text: "部门 in 研发部"
});

const baseData: PreviewDataPermissions = {
  enabled: true,
  superuser_bypass: false,
  has_any_grant: true,
  personal: [],
  dept_chain: [],
  role_grants: [
    {
      role: { pk: "r1", name: "普通用户", code: "common" },
      effective: true,
      permissions: [makeGroup("dp1", "角色通用授权")]
    },
    {
      role: { pk: "r2", name: "停用角色", code: "disabled" },
      effective: false,
      permissions: [makeGroup("dp2", "停用角色授权")]
    }
  ],
  semantic_note: "语义说明"
};

const ElTagStub = {
  name: "ElTag",
  props: {
    type: { type: String, default: "" },
    size: { type: String, default: "" }
  },
  template: '<span class="tag-stub" :data-type="type"><slot /></span>'
};

const ElTooltipStub = {
  name: "ElTooltip",
  props: { content: { type: String, default: "" } },
  template: '<span class="tooltip-stub"><slot /></span>'
};

const ElAlertStub = {
  name: "ElAlert",
  props: {
    title: { type: String, default: "" },
    type: { type: String, default: "" }
  },
  template: '<div class="alert-stub" :data-title="title" :data-type="type" />'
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

const ElTableStub = {
  name: "ElTable",
  props: { data: { type: Array, default: () => [] } },
  template: '<div class="table-stub" :data-rows="data.length"><slot /></div>'
};

const ElTableColumnStub = {
  name: "ElTableColumn",
  template: '<div class="col-stub"><slot :row="{}" /></div>'
};

const ReEmptyStub = {
  name: "ReEmpty",
  props: { description: { type: String, default: "" } },
  template: '<div class="empty-stub" :data-desc="description" />'
};

const stubs = {
  "el-tag": ElTagStub,
  "el-tooltip": ElTooltipStub,
  "el-alert": ElAlertStub,
  "el-collapse": ElCollapseStub,
  "el-collapse-item": ElCollapseItemStub,
  "el-table": ElTableStub,
  "el-table-column": ElTableColumnStub,
  ReEmpty: ReEmptyStub
};

const mountData = (data: PreviewDataPermissions) =>
  mount(PreviewDataPermission, { props: { data }, global: { stubs } });

describe("PreviewDataPermission（用户数据权限明细）", () => {
  it("role_grants：按角色分组展示名称/编码、组内授权与规则表", () => {
    const wrapper = mountData(baseData);
    const section = wrapper.find('.collapse-item[data-name="role_grants"]');
    expect(section.exists()).toBe(true);

    const text = section.text();
    expect(text).toContain("permissionPreview.roleGrants");
    expect(text).toContain("普通用户（common）");
    expect(text).toContain("停用角色（disabled）");
    expect(text).toContain("角色通用授权");
    expect(text).toContain("停用角色授权");

    const tables = section.findAll(".table-stub");
    expect(tables).toHaveLength(2);
    expect(tables.map(table => table.attributes("data-rows"))).toEqual([
      "1",
      "1"
    ]);
  });

  it("effective=false 的授权组带未生效标签与警告提示，生效组不带", () => {
    const wrapper = mountData(baseData);
    const section = wrapper.find('.collapse-item[data-name="role_grants"]');

    const ineffectiveTags = section
      .findAll(".tag-stub")
      .filter(tag => tag.text().trim() === "permissionPreview.ineffective");
    expect(ineffectiveTags).toHaveLength(1);
    expect(ineffectiveTags[0].attributes("data-type")).toBe("warning");

    const alerts = section
      .findAll(".alert-stub")
      .filter(
        alert =>
          alert.attributes("data-title") ===
          "permissionPreview.inactiveRoleHint"
      );
    expect(alerts).toHaveLength(1);
  });

  it("role_grants 为空数组时不渲染角色授权分组", () => {
    const wrapper = mountData({
      ...baseData,
      personal: [makeGroup("dp0", "个人授权组")],
      role_grants: []
    });

    expect(
      wrapper.find('.collapse-item[data-name="role_grants"]').exists()
    ).toBe(false);
    expect(wrapper.text()).not.toContain("permissionPreview.roleGrants");
    // 既有个人授权分组不受影响
    const personal = wrapper.find('.collapse-item[data-name="personal"]');
    expect(personal.exists()).toBe(true);
    expect(personal.text()).toContain("个人授权组");
  });

  it("部门链分组仍通过共用授权组组件渲染", () => {
    const wrapper = mountData({
      ...baseData,
      role_grants: [],
      dept_chain: [
        {
          dept: { pk: "d1", name: "研发部" },
          relation: "self",
          is_active: true,
          effective: true,
          permissions: [makeGroup("dp3", "部门授权组")]
        }
      ]
    });

    const chain = wrapper.find('.collapse-item[data-name="d1"]');
    expect(chain.exists()).toBe(true);
    expect(chain.text()).toContain("部门授权组");
    expect(chain.findAll(".table-stub")).toHaveLength(1);
  });
});
