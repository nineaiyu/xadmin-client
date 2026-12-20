import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  confirm: vi.fn(async () => true),
  apply: vi.fn(),
  reset: vi.fn(),
  list: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/api/system/modules", () => ({
  systemModuleApi: {
    list: mocks.list,
    apply: mocks.apply,
    reset: mocks.reset
  }
}));

import type { SystemModulesData } from "@/api/system/modules";
import { useModuleSave } from "../useModuleSave";
import { useSystemModuleDraft } from "../useSystemModuleDraft";

function payload(): SystemModulesData {
  return {
    preset: "full",
    enabled_count: 2,
    total: 3,
    module_signature: "0123456789abcdef",
    disabled: ["ai"],
    presets: [
      {
        value: "full",
        label: "全量",
        enabled_count: 2,
        module_ids: ["core_base", "chat"]
      },
      {
        value: "standard",
        label: "标配",
        enabled_count: 1,
        module_ids: ["core_base"]
      },
      {
        value: "core",
        label: "内核",
        enabled_count: 1,
        module_ids: ["core_base"]
      }
    ],
    modules: [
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
      },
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
      }
    ],
    config_snippet: "",
    effective_config_snippet: "",
    desired: { preset: "full", enabled_count: 2, disabled: ["ai"] },
    pending: false,
    diff: { enable: [], disable: [], preset_changed: false },
    override_active: false,
    override_updated_time: null,
    baseline: { preset: "full", enable: [], disable: [] },
    restart_command: "",
    docs: ""
  };
}

describe("功能模块草稿 hook 的 package_disabled 口径", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.confirm.mockResolvedValue(true);
  });

  it("预设切换使用后端下发的 presets[].module_ids 并剔除被摘包模块", async () => {
    const data = payload();
    const draft = useSystemModuleDraft();
    draft.initDraft(data);

    await draft.onPresetChange("standard");
    expect([...draft.draftEnabled.value]).toEqual(["core_base"]);
    expect(draft.draftEnabled.value.has("ai")).toBe(false);
    expect(mocks.confirm).not.toHaveBeenCalled();

    // 即使预设 module_ids 误含被摘包模块，落草稿时也会被剔除
    const polluted = payload();
    polluted.preset = "standard";
    polluted.desired = {
      preset: "standard",
      enabled_count: 1,
      disabled: ["ai", "chat"]
    };
    polluted.presets = polluted.presets.map(item =>
      item.value === "full"
        ? { ...item, module_ids: ["core_base", "chat", "ai"] }
        : item
    );
    const nextDraft = useSystemModuleDraft();
    nextDraft.initDraft(polluted);
    await nextDraft.onPresetChange("full");
    expect([...nextDraft.draftEnabled.value].sort()).toEqual([
      "chat",
      "core_base"
    ]);
    expect(nextDraft.draftEnabled.value.has("ai")).toBe(false);
  });

  it("被摘包模块开关操作被忽略且不污染草稿", () => {
    const draft = useSystemModuleDraft();
    draft.initDraft(payload());

    expect(draft.draftEnabled.value.has("ai")).toBe(false);
    draft.onToggle("ai", true);
    expect(draft.draftEnabled.value.has("ai")).toBe(false);
    expect(draft.dirty.value).toBe(false);
  });

  it("保存请求的 enable/disable 不含被摘包模块", async () => {
    const data = payload();
    const draft = useSystemModuleDraft();
    draft.initDraft(data);

    await draft.onPresetChange("core");
    draft.onToggle("chat", true);
    // 即使草稿被污染混入被摘包模块，保存载荷也不得带上它
    draft.draftEnabled.value = new Set([...draft.draftEnabled.value, "ai"]);
    expect(draft.dirty.value).toBe(true);

    mocks.apply.mockResolvedValue({ code: 1000, detail: "", data });
    const { save, saving } = useModuleSave(draft);
    await save();

    expect(mocks.confirm).toHaveBeenCalled();
    expect(mocks.apply).toHaveBeenCalledWith({
      preset: "core",
      enable: ["chat"],
      disable: []
    });
    expect(saving.value).toBe(false);
  });
});
