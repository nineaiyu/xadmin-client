import { mount } from "@vue/test-utils";
import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ state: null as unknown }));

vi.mock("../utils/hook", () => ({
  useSystemModule: () => mocks.state
}));
vi.mock("@/hooks/useDesignerGuard", () => ({
  useDesignerGuard: () => undefined
}));
vi.mock("@/components/ReReadonlyTable", () => ({
  ReReadonlyTable: { name: "ReReadonlyTable", template: "<div />" }
}));

import ModulePage from "../index.vue";

const stub = { template: "<div><slot /><slot name='header' /></div>" };

function makeState(comparison: {
  mismatch: boolean;
  backendSignature: string;
  buildSignature: string;
  missingInBuild: string[];
  extraInBuild: string[];
}) {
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
    signatureComparison: comparison,
    canApply: true,
    canReset: true,
    presets: ref([]),
    rows: ref([]),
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

function mountPage(comparison: {
  mismatch: boolean;
  backendSignature: string;
  buildSignature: string;
  missingInBuild: string[];
  extraInBuild: string[];
}) {
  mocks.state = makeState(comparison);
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
        ElTooltip: stub,
        ElSwitch: stub,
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
