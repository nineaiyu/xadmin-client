import { describe, expect, it } from "vitest";

import {
  buildModulePayload,
  desiredEnabledSet,
  diffModuleDraft,
  initModuleDraft,
  isModuleDraftDirty,
  isModuleLocked,
  moduleLevelKey,
  moduleLevelTagType,
  moduleLockedTipKey,
  packageDisabledIds,
  presetModuleIds
} from "../moduleDraft";
import type { SystemModulesData } from "@/api/system/modules";

const PRESETS = [{ value: "full", module_ids: ["chat", "ai"] }];

function payload(): SystemModulesData {
  return {
    preset: "full",
    enabled_count: 2,
    total: 2,
    module_signature: "0123456789abcdef",
    disabled: [],
    presets: PRESETS.map(item => ({
      ...item,
      label: "全量",
      enabled_count: item.module_ids.length
    })),
    modules: [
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
    ],
    config_snippet: "",
    effective_config_snippet: "",
    desired: { preset: "full", enabled_count: 2, disabled: [] },
    pending: false,
    diff: { enable: [], disable: [], preset_changed: false },
    override_active: false,
    override_updated_time: null,
    baseline: { preset: "full", enable: [], disable: [] },
    restart_command: "",
    docs: ""
  };
}

describe("模块等级渲染映射", () => {
  it("已声明的三个等级各自映射到词条与标签色", () => {
    expect(moduleLevelKey("core")).toBe("levelCore");
    expect(moduleLevelKey("standard")).toBe("levelStandard");
    expect(moduleLevelKey("optional")).toBe("levelOptional");
    expect(moduleLevelTagType("optional")).toBe("info");
  });

  it("等级缺省 / 未知时回退，不产出 systemModule.undefined 词条", () => {
    // el-table 挂载帧会以空行占位渲染单元格：row.level 为 undefined
    expect(moduleLevelKey(undefined)).toBe("levelStandard");
    expect(moduleLevelKey("")).toBe("levelStandard");
    expect(moduleLevelKey("unknown")).toBe("levelStandard");
    expect(moduleLevelTagType(undefined)).toBe("info");
    expect(moduleLevelTagType("unknown")).toBe("info");
  });
});

describe("模块草稿语义", () => {
  it("按预设推导增删项；初始草稿不脏，改动后变脏", () => {
    const data = payload();
    const allIds = data.modules.map(row => row.id);
    const draft = initModuleDraft(data);
    expect(draft.preset).toBe("full");
    expect(draft.enabled.has("chat")).toBe(true);

    expect(
      isModuleDraftDirty({
        data,
        draftPreset: draft.preset,
        draftEnabled: draft.enabled,
        allIds,
        presets: PRESETS
      })
    ).toBe(false);

    const next = new Set(draft.enabled);
    next.delete("chat");
    expect(
      isModuleDraftDirty({
        data,
        draftPreset: draft.preset,
        draftEnabled: next,
        allIds,
        presets: PRESETS
      })
    ).toBe(true);

    // 预设默认开启项被关闭 → 落 disable；非默认项开启 → 落 enable
    expect(
      buildModulePayload({
        preset: "full",
        enabled: new Set<string>(),
        allIds,
        presets: PRESETS
      })
    ).toEqual({ preset: "full", enable: [], disable: ["chat"] });
    expect(
      buildModulePayload({
        preset: "core",
        enabled: new Set(["chat"]),
        allIds,
        presets: PRESETS
      })
    ).toEqual({ preset: "core", enable: ["chat"], disable: [] });
  });

  it("保存确认的变更摘要按启用集合与预设计算", () => {
    const data = payload();
    data.modules.push({
      id: "ai",
      label: "AI",
      level: "optional",
      depends: [],
      menus: 1,
      routes: 1,
      enabled: true,
      package_disabled: false,
      note: ""
    });
    const allIds = data.modules.map(row => row.id);
    expect(
      diffModuleDraft({
        data,
        draftPreset: "full",
        draftEnabled: new Set(["chat"]),
        allIds
      })
    ).toEqual({
      presetChanged: false,
      from: "full",
      to: "full",
      enable: [],
      disable: ["ai"]
    });
    expect(
      diffModuleDraft({
        data,
        draftPreset: "core",
        draftEnabled: new Set(["chat", "ai"]),
        allIds
      })
    ).toEqual({
      presetChanged: true,
      from: "full",
      to: "core",
      enable: [],
      disable: []
    });
  });
});

function packageDisabledPayload(): SystemModulesData {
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
    // 故意不把 ai 放进 desired.disabled，验证前端仅凭 package_disabled 也会兜底
    desired: { preset: "full", enabled_count: 2, disabled: [] },
    pending: false,
    diff: { enable: [], disable: [], preset_changed: false },
    override_active: false,
    override_updated_time: null,
    baseline: { preset: "full", enable: [], disable: [] },
    restart_command: "",
    docs: ""
  };
}

describe("被摘包模块（package_disabled）", () => {
  it("草稿初始化与期望启用集合永不包含被摘包模块", () => {
    const data = packageDisabledPayload();
    const allIds = data.modules.map(row => row.id);
    const draft = initModuleDraft(data);
    expect([...draft.enabled].sort()).toEqual(["chat", "core_base"]);
    expect(draft.enabled.has("ai")).toBe(false);
    expect([...desiredEnabledSet(data, allIds)].sort()).toEqual([
      "chat",
      "core_base"
    ]);
    expect([...packageDisabledIds(data.modules)]).toEqual(["ai"]);
  });

  it("差异展示与脏检查忽略被摘包模块", () => {
    const data = packageDisabledPayload();
    const allIds = data.modules.map(row => row.id);
    const draft = initModuleDraft(data);
    expect(
      diffModuleDraft({
        data,
        draftPreset: "full",
        draftEnabled: new Set([...draft.enabled, "ai"]),
        allIds
      })
    ).toEqual({
      presetChanged: false,
      from: "full",
      to: "full",
      enable: [],
      disable: []
    });
    expect(
      isModuleDraftDirty({
        data,
        draftPreset: "full",
        draftEnabled: new Set([...draft.enabled, "ai"]),
        allIds,
        presets: data.presets
      })
    ).toBe(false);
  });

  it("预设 module_ids 以后端下发为准并剔除被摘包模块", () => {
    const data = packageDisabledPayload();
    expect([...presetModuleIds(data.presets, "full")]).toEqual([
      "core_base",
      "chat"
    ]);
    expect([...presetModuleIds(data.presets, "core")]).toEqual(["core_base"]);
    expect([
      ...presetModuleIds(
        [{ value: "full", module_ids: ["chat", "ai"] }],
        "full",
        ["ai"]
      )
    ]).toEqual(["chat"]);
  });

  it("保存载荷的 enable/disable 均不含被摘包模块", () => {
    const data = packageDisabledPayload();
    const allIds = data.modules.map(row => row.id);
    expect(
      buildModulePayload({
        preset: "core",
        enabled: new Set(["core_base", "chat", "ai"]),
        allIds,
        presets: data.presets,
        packageDisabled: ["ai"]
      })
    ).toEqual({ preset: "core", enable: ["chat"], disable: [] });
  });
});

describe("模块开关锁定口径", () => {
  it("被摘包模块与内核模块分别给出不同锁定原因，普通模块不锁定", () => {
    expect(isModuleLocked({ level: "core", package_disabled: false })).toBe(
      true
    );
    expect(moduleLockedTipKey({ level: "core", package_disabled: false })).toBe(
      "coreLocked"
    );
    expect(isModuleLocked({ level: "optional", package_disabled: true })).toBe(
      true
    );
    expect(
      moduleLockedTipKey({ level: "optional", package_disabled: true })
    ).toBe("packageDisabledLocked");
    expect(isModuleLocked({ level: "optional", package_disabled: false })).toBe(
      false
    );
    expect(
      moduleLockedTipKey({ level: "optional", package_disabled: false })
    ).toBe("");
    // el-table 占位空行容错
    expect(isModuleLocked({})).toBe(false);
    expect(moduleLockedTipKey(undefined)).toBe("");
  });
});
