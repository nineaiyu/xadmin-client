import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string) =>
        ({
          "permissionPreview.enabled": "已启用",
          "permissionPreview.disabled": "已停用"
        })[key] ?? key
    })
  };
});

import PreviewDescriptions from "../src/PreviewDescriptions.vue";
import PreviewMenuTree from "../src/PreviewMenuTree.vue";
import PreviewRuleGroupTable from "../src/PreviewRuleGroupTable.vue";
import PreviewStatusTag from "../src/PreviewStatusTag.vue";
import { translateMenuTitle } from "../src/title";
import type {
  PreviewMenuItem,
  PreviewRule
} from "@/api/types/permission-preview";

/** el-tag 替身：透传 type 并渲染文本 */
const ElTagStub = {
  name: "ElTag",
  props: {
    type: { type: String, default: "" },
    size: { type: String, default: "" }
  },
  template: '<span class="tag-stub" :data-type="type"><slot /></span>'
};

/** el-descriptions 替身：透传 title/column/border/size 并渲染插槽 */
const ElDescriptionsStub = {
  name: "ElDescriptions",
  props: {
    title: { type: String, default: "" },
    column: { type: Number, default: 3 },
    border: { type: Boolean, default: false },
    size: { type: String, default: "" }
  },
  template:
    '<div class="descriptions-stub" :data-column="column" :data-border="border" :data-size="size" :data-title="title"><slot /></div>'
};

describe("PreviewStatusTag（启用/停用状态标签）", () => {
  it("启用：success 配色 + enabled 文案", () => {
    const wrapper = mount(PreviewStatusTag, {
      props: { active: true },
      global: { stubs: { "el-tag": ElTagStub } }
    });
    const tag = wrapper.find(".tag-stub");
    expect(tag.attributes("data-type")).toBe("success");
    expect(tag.text()).toBe("已启用");
  });

  it("停用：info 配色 + disabled 文案", () => {
    const wrapper = mount(PreviewStatusTag, {
      props: { active: false },
      global: { stubs: { "el-tag": ElTagStub } }
    });
    const tag = wrapper.find(".tag-stub");
    expect(tag.attributes("data-type")).toBe("info");
    expect(tag.text()).toBe("已停用");
  });
});

/** el-tree 替身：渲染每个根节点的默认插槽（预览只读树自定义了节点内容） */
const ElTreeStub = {
  name: "ElTree",
  props: {
    data: { type: Array, default: () => [] },
    props: { type: Object, default: () => ({}) },
    nodeKey: { type: String, default: "" },
    defaultExpandAll: { type: Boolean, default: false }
  },
  template:
    '<div class="tree-stub"><div v-for="node in data" :key="node.pk" class="tree-node"><slot :data="node" /></div></div>'
};

describe("PreviewMenuTree（可见菜单树标题）", () => {
  it("种子菜单的词条 key 按当前语言展示，不泄漏 menus.xxx", () => {
    const data: PreviewMenuItem[] = [
      {
        pk: "m1",
        name: "SystemManagement",
        rank: 1,
        path: "/system",
        menu_type: 0,
        parent: null,
        title: "menus.sysManagement"
      }
    ];
    const wrapper = mount(PreviewMenuTree, {
      props: { data },
      global: { stubs: { "el-tree": ElTreeStub, "el-tag": ElTagStub } }
    });
    const text = wrapper.find(".tree-node").text();
    expect(text).toContain("系统管理");
    expect(text).not.toContain("menus.");
  });
});

describe("translateMenuTitle（菜单标题翻译）", () => {
  it("词条 key 走翻译，普通标题原样返回，空值返回空串", () => {
    expect(translateMenuTitle("menus.sysManagement")).toBe("系统管理");
    expect(translateMenuTitle("用户管理")).toBe("用户管理");
    expect(translateMenuTitle()).toBe("");
  });
});

describe("PreviewDescriptions（预览信息块外壳）", () => {
  it("统一外壳参数（三列/边框/small）并渲染插槽", () => {
    const wrapper = mount(PreviewDescriptions, {
      slots: { default: "<div class='slot-item'>内容</div>" },
      global: { stubs: { "el-descriptions": ElDescriptionsStub } }
    });
    const stub = wrapper.find(".descriptions-stub");
    expect(stub.exists()).toBe(true);
    expect(stub.attributes("data-column")).toBe("3");
    expect(stub.attributes("data-border")).toBe("true");
    expect(stub.attributes("data-size")).toBe("small");
    expect(wrapper.find(".slot-item").exists()).toBe(true);
  });

  it("标题透传给 el-descriptions 的 title 属性", () => {
    const wrapper = mount(PreviewDescriptions, {
      props: { title: "基本信息" },
      global: { stubs: { "el-descriptions": ElDescriptionsStub } }
    });
    expect(wrapper.find(".descriptions-stub").attributes("data-title")).toBe(
      "基本信息"
    );
  });
});

/** el-table 替身：DataTable 只透传 data 与插槽，这里暴露行数供断言 */
const ElTableStub = {
  name: "ElTable",
  props: {
    data: { type: Array, default: () => [] },
    size: { type: String, default: "" },
    border: { type: Boolean, default: false }
  },
  template: '<div class="table-stub" :data-rows="data.length"><slot /></div>'
};

/** el-table-column 替身：attrs 落在根节点，按 prop/label 断言列声明 */
const ElTableColumnStub = {
  name: "ElTableColumn",
  template: '<div class="col-stub"><slot :row="{}" /></div>'
};

describe("PreviewRuleGroupTable（数据权限规则组表格）", () => {
  const rules: PreviewRule[] = [
    {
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
    },
    {
      table: "system_userinfo",
      table_label: "用户",
      field: "creator",
      field_label: "创建人",
      type: "personal",
      type_text: "个人",
      match: "exact",
      match_text: "等于",
      value: "xadmin",
      value_text: "xadmin",
      exclude: true
    }
  ];

  const stubs = {
    "el-table": ElTableStub,
    "el-table-column": ElTableColumnStub,
    "el-tag": ElTagStub
  };

  it("迁移到 DataTable 后仍渲染六列固定口径（表/字段/类型/匹配/值/排除）", () => {
    const wrapper = mount(PreviewRuleGroupTable, {
      props: { rules },
      global: { stubs }
    });
    expect(wrapper.find(".table-stub").attributes("data-rows")).toBe("2");
    const columns = wrapper.findAll(".col-stub");
    expect(columns).toHaveLength(6);
    expect(columns.map(column => column.attributes("prop"))).toEqual([
      "table_label",
      "field_label",
      "type_text",
      "match_text",
      "value_text",
      undefined
    ]);
    expect(columns[0].attributes("label")).toBe("permissionPreview.colTable");
    expect(columns[5].attributes("label")).toBe("permissionPreview.colExclude");
  });
});
