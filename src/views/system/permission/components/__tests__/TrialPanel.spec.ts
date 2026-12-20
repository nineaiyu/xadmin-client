import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { FieldTrialResult } from "@/api/types/permission-preview";

const state = vi.hoisted(() => ({
  fieldResult: null as FieldTrialResult | null
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
    locale: { value: "zh-CN" }
  })
}));

vi.mock("../useTrialPanel", async () => {
  const { computed, ref } = await import("vue");
  return {
    useTrialPanel: () => ({
      t: (key: string) => key,
      activeNames: ref(["trial"]),
      canTrial: computed(() => true),
      scope: ref("field"),
      targetUser: ref(null),
      formMode: ref(0),
      isEdit: computed(() => false),
      boundMenuPks: ref([]),
      model: ref(""),
      menuContext: ref("menu-1"),
      loading: ref(false),
      result: ref(null),
      effectiveMode: ref(0),
      modeOverridden: computed(() => false),
      modelOptions: ref([]),
      canRunData: computed(() => false),
      dataStale: computed(() => false),
      handleModeChange: vi.fn(),
      runDataTrial: vi.fn(),
      fieldResult: ref(state.fieldResult),
      fieldModelOptions: ref([]),
      draftFieldModel: ref(""),
      draftFieldNames: ref([]),
      draftFieldNameOptions: ref([]),
      draftEntries: ref([]),
      canRunField: computed(() => true),
      addDraftFields: vi.fn(),
      removeDraftEntry: vi.fn(),
      runFieldTrial: vi.fn()
    })
  };
});

import TrialPanel from "../TrialPanel.vue";

const ElTagStub = {
  name: "ElTag",
  props: {
    type: { type: String, default: "" },
    size: { type: String, default: "" }
  },
  template: '<span class="tag-stub" :data-type="type"><slot /></span>'
};

const PassthroughStub = {
  template: "<div><slot /></div>"
};

const fieldResult: FieldTrialResult = {
  scope: "field",
  menu: { pk: "menu-1", title: "书目管理" },
  enabled: true,
  superuser_bypass: false,
  draft_applied: true,
  models: [
    {
      model: "demo.book",
      model_label: "书籍",
      configured: true,
      fields: ["name", "isbn", "author"],
      field_labels: ["书名", "ISBN", "作者"],
      readonly_fields: ["isbn"],
      draft_fields: ["author"],
      total_fields: 3,
      total_field_labels: ["书名", "ISBN", "作者"]
    }
  ],
  note: null
};

const mountTrialPanel = (result: FieldTrialResult) => {
  state.fieldResult = result;
  return mount(TrialPanel, {
    props: { rules: [], ruleList: [], fieldRuleList: [], menus: [] },
    global: {
      stubs: {
        SearchPicker: PassthroughStub,
        TrialResultPanel: PassthroughStub,
        "el-collapse": PassthroughStub,
        "el-collapse-item": PassthroughStub,
        "el-alert": {
          props: ["title"],
          template: '<div class="alert-stub">{{ title }}</div>'
        },
        "el-radio-group": PassthroughStub,
        "el-radio-button": PassthroughStub,
        "el-select": PassthroughStub,
        "el-option": PassthroughStub,
        "el-button": PassthroughStub,
        "el-text": PassthroughStub,
        "el-tooltip": PassthroughStub,
        "el-tag": ElTagStub
      }
    }
  });
};

describe("TrialPanel 字段试算只读标记", () => {
  it("字段清单按 fields 顺序渲染，只读字段旁附只读标签", () => {
    const wrapper = mountTrialPanel(fieldResult);

    expect(wrapper.findAll(".tag-stub").map(tag => tag.text().trim())).toEqual([
      "permissionPreview.draftApplied",
      "demo.book",
      "permissionPreview.fieldVisible",
      "书名",
      "ISBN",
      "permissionPreview.readonlyField",
      "作者"
    ]);
    const readonlyTags = wrapper
      .findAll(".tag-stub")
      .filter(tag => tag.text().trim() === "permissionPreview.readonlyField");
    expect(readonlyTags).toHaveLength(1);
    expect(readonlyTags[0].attributes("data-type")).toBe("warning");
  });

  it("readonly_fields 为空时不渲染只读标签", () => {
    const wrapper = mountTrialPanel({
      ...fieldResult,
      models: [{ ...fieldResult.models[0], readonly_fields: [] }]
    });

    expect(wrapper.text()).not.toContain("permissionPreview.readonlyField");
    expect(wrapper.findAll(".tag-stub").map(tag => tag.text().trim())).toEqual([
      "permissionPreview.draftApplied",
      "demo.book",
      "permissionPreview.fieldVisible",
      "书名",
      "ISBN",
      "作者"
    ]);
  });
});
