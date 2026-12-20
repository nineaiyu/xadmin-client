import { mount } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ state: null as unknown }));

vi.mock("../utils/hook", () => ({
  useSystemModule: () => mocks.state
}));
vi.mock("@/hooks/useDesignerGuard", () => ({
  useDesignerGuard: () => undefined
}));
vi.mock("@/components/ReReadonlyTable", () => ({
  ReReadonlyTable: {
    name: "ReReadonlyTable",
    props: ["rows", "columns", "rowKey"],
    template: `
      <div data-testid="readonly-table">
        <div v-for="row in rows" :key="row.id" :data-row-id="row.id">
          <div data-slot="level"><slot name="level" :row="row" :$index="0" /></div>
          <div data-slot="status"><slot name="status" :row="row" :$index="0" /></div>
          <div data-slot="enableSwitch"><slot name="enableSwitch" :row="row" :$index="0" /></div>
          <div data-slot="coverage"><slot name="coverage" :row="row" :$index="0" /></div>
          <div data-slot="depends"><slot name="depends" :row="row" :$index="0" /></div>
        </div>
      </div>
    `
  }
}));

import ModulePage from "../index.vue";
import { isModuleLocked, moduleLockedTipKey } from "../utils/moduleDraft";

const stub = { template: "<div><slot /><slot name='header' /></div>" };

const ElSwitchStub = defineComponent({
  name: "ElSwitch",
  props: {
    modelValue: { type: Boolean, default: false },
    disabled: { type: Boolean, default: false }
  },
  emits: ["change"],
  template:
    '<button data-testid="switch" :disabled="disabled" @click="$emit(\'change\', !modelValue)" />'
});

const ElTooltipStub = defineComponent({
  name: "ElTooltip",
  props: {
    disabled: { type: Boolean, default: false },
    content: { type: String, default: "" }
  },
  template:
    '<span data-testid="tooltip" :data-tooltip-disabled="String(disabled)" :data-tooltip-content="content"><slot /></span>'
});

type ModuleRow = {
  id: string;
  label: string;
  level: string;
  depends: string[];
  menus: number;
  routes: number;
  enabled: boolean;
  package_disabled: boolean;
  note: string;
};

function makeState(
  comparison: {
    mismatch: boolean;
    backendSignature: string;
    buildSignature: string;
    missingInBuild: string[];
    extraInBuild: string[];
  },
  rows: ModuleRow[] = []
) {
  const data = ref({
    preset: "full",
    enabled_count: 24,
    total: 24,
    module_signature: comparison.backendSignature,
    disabled: [],
    presets: [],
    modules: [],
    config_snippet: "",
    effective_config_snippet: "",
    desired: { preset: "full", enabled_count: 24, disabled: [] },
    pending: false,
    diff: { enable: [], disable: [], preset_changed: false },
    override_active: false,
    override_updated_time: null,
    baseline: { preset: "full", enable: [], disable: [] },
    restart_command: "",
    docs: ""
  });
  return {
    t: (key: string) => key,
    loading: ref(false),
    loadError: ref(false),
    saving: ref(false),
    data,
    dirty: ref(false),
    draftPreset: ref("full"),
    draftEnabled: ref(new Set<string>()),
    moduleLevelKey: () => "levelCore",
    moduleLevelTagType: () => "info",
    isModuleLocked,
    moduleLockedTipKey,
    signatureComparison: comparison,
    canApply: true,
    canReset: true,
    presets: ref([]),
    rows: ref(rows),
    summary: ref(""),
    baselineText: ref(""),
    onPresetChange: vi.fn(),
    onToggle: vi.fn(),
    save: vi.fn(),
    resetToBaseline: vi.fn(),
    copyText: vi.fn(),
    load: vi.fn()
  };
}

function mountPage(
  comparison: {
    mismatch: boolean;
    backendSignature: string;
    buildSignature: string;
    missingInBuild: string[];
    extraInBuild: string[];
  },
  rows: ModuleRow[] = []
) {
  mocks.state = makeState(comparison, rows);
  return mount(ModulePage, {
    global: {
      components: {
        ElAlert: stub,
        ElCard: stub,
        ElTag: stub,
        ElButton: stub,
        ElResult: stub,
        ElRadioGroup: stub,
        ElRadioButton: stub,
        ElTooltip: ElTooltipStub,
        ElSwitch: ElSwitchStub,
        ElInput: stub
      },
      directives: { loading: () => undefined }
    }
  });
}

describe("模块管理页前后端模块组合告警", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("签名不一致时页面顶部渲染告警并列出双方签名与差异", () => {
    const wrapper = mountPage({
      mismatch: true,
      backendSignature: "aaaaaaaaaaaaaaaa",
      buildSignature: "bbbbbbbbbbbbbbbb",
      missingInBuild: ["chat"],
      extraInBuild: ["ai"]
    });
    const alert = wrapper.find('[data-testid="module-signature-alert"]');
    expect(alert.exists()).toBe(true);
    expect(alert.text()).toContain("systemModule.signatureMismatch");
    expect(alert.text()).toContain("systemModule.signatureMismatchDetail");
    expect(
      wrapper.find('[data-testid="module-signature-missing"]').text()
    ).toContain("systemModule.signatureMissingInBuild");
    expect(
      wrapper.find('[data-testid="module-signature-extra"]').text()
    ).toContain("systemModule.signatureExtraInBuild");
  });

  it("签名一致时不渲染告警", () => {
    const wrapper = mountPage({
      mismatch: false,
      backendSignature: "aaaaaaaaaaaaaaaa",
      buildSignature: "aaaaaaaaaaaaaaaa",
      missingInBuild: [],
      extraInBuild: []
    });
    expect(
      wrapper.find('[data-testid="module-signature-alert"]').exists()
    ).toBe(false);
  });
});

const ROWS: ModuleRow[] = [
  {
    id: "ai",
    label: "AI",
    level: "optional",
    depends: [],
    menus: 1,
    routes: 1,
    enabled: false,
    package_disabled: true,
    note: ""
  },
  {
    id: "core_base",
    label: "内核基础",
    level: "core",
    depends: [],
    menus: 1,
    routes: 1,
    enabled: true,
    package_disabled: false,
    note: ""
  },
  {
    id: "chat",
    label: "聊天室",
    level: "optional",
    depends: [],
    menus: 1,
    routes: 1,
    enabled: true,
    package_disabled: false,
    note: ""
  }
];

describe("模块管理页被摘包模块展示与开关锁定", () => {
  const comparison = {
    mismatch: false,
    backendSignature: "aaaaaaaaaaaaaaaa",
    buildSignature: "aaaaaaaaaaaaaaaa",
    missingInBuild: [],
    extraInBuild: []
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("被摘包模块显示所属包已摘除标识并锁定开关，原因文案与内核锁区分", () => {
    const wrapper = mountPage(comparison, ROWS);

    const aiRow = wrapper.find('[data-row-id="ai"]');
    const aiStatus = aiRow.find('[data-slot="status"]');
    expect(
      aiStatus.find('[data-testid="module-package-disabled-tag"]').text()
    ).toContain("systemModule.packageDisabled");
    expect(aiStatus.text()).not.toContain("systemModule.disabled");
    expect(
      aiRow.find('[data-testid="switch"]').attributes("disabled")
    ).toBeDefined();
    const aiTooltip = aiRow.find('[data-testid="tooltip"]');
    expect(aiTooltip.attributes("data-tooltip-disabled")).toBe("false");
    expect(aiTooltip.attributes("data-tooltip-content")).toBe(
      "systemModule.packageDisabledLocked"
    );

    const coreRow = wrapper.find('[data-row-id="core_base"]');
    expect(
      coreRow.find('[data-testid="module-package-disabled-tag"]').exists()
    ).toBe(false);
    expect(
      coreRow.find('[data-testid="switch"]').attributes("disabled")
    ).toBeDefined();
    const coreTooltip = coreRow.find('[data-testid="tooltip"]');
    expect(coreTooltip.attributes("data-tooltip-disabled")).toBe("false");
    expect(coreTooltip.attributes("data-tooltip-content")).toBe(
      "systemModule.coreLocked"
    );

    const chatRow = wrapper.find('[data-row-id="chat"]');
    expect(
      chatRow.find('[data-testid="module-package-disabled-tag"]').exists()
    ).toBe(false);
    expect(
      chatRow.find('[data-testid="switch"]').attributes("disabled")
    ).toBeUndefined();
    const chatTooltip = chatRow.find('[data-testid="tooltip"]');
    expect(chatTooltip.attributes("data-tooltip-disabled")).toBe("true");
    expect(chatTooltip.attributes("data-tooltip-content")).toBe("");
  });
});
