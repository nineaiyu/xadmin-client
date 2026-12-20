import {
  computed,
  defineComponent,
  h,
  inject,
  provide,
  type ComputedRef
} from "vue";
import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: { value: "zh-CN" }
  })
}));

import PreviewDataRuleGroupItem from "../src/PreviewDataRuleGroupItem.vue";
import PreviewFieldMatrix from "../src/PreviewFieldMatrix.vue";
import { toFieldMatrixEntries } from "../src/fieldMatrix";
import type {
  PreviewDataRuleGroup,
  PreviewFieldRow
} from "@/api/types/permission-preview";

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

const ElTableStub = {
  name: "ElTable",
  props: { data: { type: Array, default: () => [] } },
  template: '<div class="table-stub"><slot /></div>'
};

const ElTableColumnStub = {
  name: "ElTableColumn",
  template: '<div class="col-stub"><slot :row="{}" /></div>'
};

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

const baseGroup: PreviewDataRuleGroup = {
  pk: "dp1",
  name: "本部门数据",
  is_active: true,
  mode_type: 1,
  menus: [{ pk: "m1", title: "用户管理" }],
  menu_scoped: true,
  rules: [rule],
  rule_text: "部门 in 研发部"
};

describe("PreviewDataRuleGroupItem（数据权限授权组共用渲染）", () => {
  it("渲染组名、生效模式、绑定菜单标题与规则表", () => {
    const wrapper = mount(PreviewDataRuleGroupItem, {
      props: { group: baseGroup },
      global: {
        stubs: {
          "el-tag": ElTagStub,
          "el-tooltip": ElTooltipStub,
          "el-table": ElTableStub,
          "el-table-column": ElTableColumnStub
        }
      }
    });

    const text = wrapper.text();
    expect(text).toContain("本部门数据");
    expect(text).toContain("permissionPreview.modeAnd");
    expect(text).toContain("permissionPreview.boundMenus");
    expect(text).toContain("用户管理");
    expect(wrapper.find(".tooltip-stub").exists()).toBe(true);
    expect(wrapper.findAll(".col-stub")).toHaveLength(6);
    const tags = wrapper.findAll(".tag-stub");
    expect(tags).toHaveLength(1);
    expect(tags[0].text()).toBe("permissionPreview.boundMenus");
  });

  it("通用授权（未绑定菜单）+ 停用组：无菜单标记，展示停用标签与或模式", () => {
    const wrapper = mount(PreviewDataRuleGroupItem, {
      props: {
        group: {
          ...baseGroup,
          menus: [],
          menu_scoped: false,
          is_active: false,
          mode_type: 0
        }
      },
      global: {
        stubs: {
          "el-tag": ElTagStub,
          "el-tooltip": ElTooltipStub,
          "el-table": ElTableStub,
          "el-table-column": ElTableColumnStub
        }
      }
    });

    const text = wrapper.text();
    expect(text).toContain("permissionPreview.generalGrant");
    expect(text).toContain("permissionPreview.modeOr");
    expect(text).not.toContain("permissionPreview.menuScopedHint");
    expect(wrapper.find(".tooltip-stub").exists()).toBe(false);
    const tags = wrapper.findAll(".tag-stub");
    expect(tags).toHaveLength(1);
    expect(tags[0].text()).toBe("permissionPreview.disabled");
  });
});

/** 表格桩：把行数据经 provide 下发给列桩，列按行调用默认插槽（模拟 el-table 的回填） */
const TableWithRowsStub = defineComponent({
  name: "ElTable",
  props: { data: { type: Array, default: () => [] } },
  setup(props, { slots }) {
    provide(
      "previewTableRows",
      computed(() => props.data ?? [])
    );
    return () => h("div", { class: "table-stub" }, slots.default?.());
  }
});

const TableColumnWithRowsStub = defineComponent({
  name: "ElTableColumn",
  setup(_, { attrs, slots }) {
    const rows = inject<ComputedRef<unknown[]>>("previewTableRows");
    return () =>
      h(
        "div",
        { class: "col-stub", "data-label": attrs.label },
        rows?.value.map(row => slots.default?.({ row }))
      );
  }
});

const ElCollapseStub = {
  name: "ElCollapse",
  template: "<div class='collapse-stub'><slot /></div>"
};

const ElCollapseItemStub = {
  name: "ElCollapseItem",
  props: { title: { type: String, default: "" } },
  template:
    '<section class="collapse-item"><header class="collapse-title">{{ title }}<slot name="title" /></header><div class="collapse-body"><slot /></div></section>'
};

const fieldRow: PreviewFieldRow = {
  menu: { pk: "m1", title: "用户管理" },
  role: { pk: "r1", name: "管理员" },
  model: "system.UserInfo",
  model_label: "用户",
  fields: ["username", "email", "phone"],
  field_labels: ["用户名", "邮箱", "手机号"],
  readonly_fields: ["email"]
};

const matrixEntries = toFieldMatrixEntries([fieldRow]);

const fieldStubs = {
  "el-tag": ElTagStub,
  "el-tooltip": ElTooltipStub,
  "el-collapse": ElCollapseStub,
  "el-collapse-item": ElCollapseItemStub,
  "el-table": TableWithRowsStub,
  "el-table-column": TableColumnWithRowsStub
};

const cellTagTexts = (wrapper: ReturnType<typeof mount>, label: string) => {
  const column = wrapper.find(`.col-stub[data-label="${label}"]`);
  return column
    .findAll(".tag-stub")
    .map(tag => tag.text().trim())
    .filter(Boolean);
};

describe("PreviewFieldMatrix（字段只读标记）", () => {
  it("折叠形态：按 fields 顺序渲染标签，只读字段旁附只读标记", () => {
    const wrapper = mount(PreviewFieldMatrix, {
      props: { entries: matrixEntries, variant: "collapse" },
      global: { stubs: fieldStubs }
    });

    const tags = wrapper.findAll(".tag-stub");
    expect(tags.map(tag => tag.text().trim())).toEqual([
      "用户名",
      "邮箱",
      "permissionPreview.readonlyField",
      "手机号"
    ]);
    const readonlyTag = tags.find(
      tag => tag.text().trim() === "permissionPreview.readonlyField"
    );
    expect(readonlyTag?.attributes("data-type")).toBe("warning");
  });

  it("表格形态：字段列按顺序渲染并标记只读字段", () => {
    const wrapper = mount(PreviewFieldMatrix, {
      props: { entries: matrixEntries },
      global: { stubs: fieldStubs }
    });

    expect(cellTagTexts(wrapper, "permissionPreview.colFields")).toEqual([
      "用户名",
      "邮箱",
      "permissionPreview.readonlyField",
      "手机号"
    ]);
  });

  it("表格紧凑形态（部门预览）：模型列内同样按顺序标记只读字段", () => {
    const wrapper = mount(PreviewFieldMatrix, {
      props: { entries: matrixEntries, compact: true },
      global: { stubs: fieldStubs }
    });

    expect(cellTagTexts(wrapper, "permissionPreview.colModel")).toEqual([
      "用户名",
      "邮箱",
      "permissionPreview.readonlyField",
      "手机号"
    ]);
  });

  it("readonly_fields 为空时不渲染任何只读标记", () => {
    const entries = toFieldMatrixEntries([
      { ...fieldRow, readonly_fields: [] }
    ]);
    const wrapper = mount(PreviewFieldMatrix, {
      props: { entries, variant: "collapse" },
      global: { stubs: fieldStubs }
    });

    expect(wrapper.findAll(".tag-stub").map(tag => tag.text().trim())).toEqual([
      "用户名",
      "邮箱",
      "手机号"
    ]);
    expect(wrapper.text()).not.toContain("permissionPreview.readonlyField");
  });
});
