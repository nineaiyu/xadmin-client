import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ElButton, ElTag } from "element-plus";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: (key: string) => key, locale: { value: "zh-CN" } })
}));
vi.mock("@/components/ReEmpty", () => ({
  default: {
    name: "ReEmpty",
    props: ["description"],
    template: "<div class='re-empty'>{{ description }}</div>"
  }
}));
// 试算面板与规则表单只验证宿主侧的接线，内部实现各自有用例
vi.mock("./TrialPanel.vue", () => ({
  default: { name: "TrialPanel", props: ["rules"], template: "<div />" }
}));
vi.mock("./RuleEditForm.vue", () => ({
  default: {
    name: "RuleEditForm",
    props: ["modelValue", "fieldLookupsData", "valuesData"],
    emits: ["update:modelValue", "submit", "cancel"],
    template: `<div class="rule-edit-card">
      <button class="stub-save" @click="$emit('cancel')" />
      <button
        class="stub-submit"
        @click="
          $emit('update:modelValue', { table: 'demo.book', field: 'title', match: 'exact', exclude: false, type: 'value.text', value: 'x' });
          $emit('submit');
        "
      />
    </div>`
  }
}));

import RuleListEditor from "./RuleListEditor.vue";
import type { FieldRuleRow } from "./utils/types";

const rule: FieldRuleRow = {
  table: "demo.book",
  field: "title",
  match: "exact",
  exclude: false,
  type: "value.text",
  value: "x"
};

const popoverStub = {
  name: "ElPopover",
  template: "<div><slot name='reference' /></div>"
};

const popconfirmStub = {
  name: "ElPopconfirm",
  template: "<div><slot name='reference' /></div>"
};

function mountEditor(dataList: FieldRuleRow[] = []) {
  return mount(RuleListEditor, {
    props: { dataList },
    global: {
      components: { ElButton, ElTag },
      stubs: { "el-popover": popoverStub, "el-popconfirm": popconfirmStub },
      directives: { tippy: {} }
    }
  });
}

/** 最近一次上抛的规则载荷（`change` 事件） */
function lastPayload(wrapper: ReturnType<typeof mountEditor>) {
  const events = wrapper.emitted("change") ?? [];
  return events[events.length - 1]?.[0] as FieldRuleRow[];
}

describe("RuleListEditor 行编辑接线", () => {
  it("新增卡片提交后落成规则行并上抛纯规则载荷", async () => {
    const wrapper = mountEditor();
    expect(wrapper.find(".re-empty").text()).toBe(
      "systemPermission.editor.emptyRules"
    );

    await wrapper.find('[data-testid="rule-add"]').trigger("click");
    await wrapper.find(".rule-edit-card .stub-submit").trigger("click");

    expect(wrapper.findAll('[data-testid="rule-row"]')).toHaveLength(1);
    expect(lastPayload(wrapper)).toEqual([rule]);
    // 编辑器内部身份不外泄
    expect("_rid" in (lastPayload(wrapper)[0] as object)).toBe(false);
  });

  it("「全部数据」模板直接落行，重复点击不追加第二条", async () => {
    const wrapper = mountEditor();
    const preset = wrapper
      .findAll("button")
      .find(button => button.text() === "systemPermission.preset_all");

    await preset?.trigger("click");
    await preset?.trigger("click");

    expect(wrapper.findAll('[data-testid="rule-row"]')).toHaveLength(1);
    expect(lastPayload(wrapper)[0]).toMatchObject({
      table: "*",
      field: "*",
      match: "all",
      type: "value.all"
    });
  });

  it("外部回写同一份规则不打断编辑态，回写不同数据才作废旧编辑", async () => {
    const wrapper = mountEditor();
    await wrapper.find('[data-testid="rule-add"]').trigger("click");
    await wrapper.find(".rule-edit-card .stub-submit").trigger("click");

    await wrapper.find('[aria-label="buttons.edit"]').trigger("click");
    expect(wrapper.find(".rule-edit-card").exists()).toBe(true);

    // 父级把上抛值原样回写：不重置内部状态
    await wrapper.setProps({ dataList: [{ ...rule }] });
    expect(wrapper.find(".rule-edit-card").exists()).toBe(true);

    // 外部整体替换：旧草稿作废
    await wrapper.setProps({ dataList: [{ ...rule, value: "y" }] });
    expect(wrapper.find(".rule-edit-card").exists()).toBe(false);
    expect(wrapper.find(".rule-row-summary").text()).toContain("title");
  });

  it("只读态不进入新增卡片", async () => {
    const wrapper = mountEditor();
    await wrapper.setProps({ disabled: true });
    await wrapper.find('[data-testid="rule-add"]').trigger("click");

    expect(wrapper.find(".rule-edit-card").exists()).toBe(false);
  });
});
