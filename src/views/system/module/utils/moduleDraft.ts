import type {
  ModuleLevel,
  SystemModuleApplyPayload,
  SystemModuleItem,
  SystemModulesData
} from "@/api/system/modules";

/**
 * 功能模块页的草稿纯函数（自 hook.ts 抽出，控制单文件行数）：
 * 预设/启用集合与 config.yml 语义的互转、脏检查与草稿初始化。
 */

type ModuleLockRow = {
  level?: string;
  package_disabled?: boolean;
};

export const MODULE_LEVEL_KEY: Record<ModuleLevel, string> = {
  core: "levelCore",
  standard: "levelStandard",
  optional: "levelOptional"
};

/**
 * 等级 → 词条后缀（缺省回退「标配」）。
 *
 * 必须容错：el-table 在挂载/无数据帧会以空行（`{}`）占位渲染一次具名插槽单元格，
 * 此时 `row.level` 为 undefined，直接索引会拼出 `systemModule.undefined` 并在
 * 控制台抛 intlify 缺失词条告警。
 */
export function moduleLevelKey(level?: string): string {
  return MODULE_LEVEL_KEY[level as ModuleLevel] ?? MODULE_LEVEL_KEY.standard;
}

/** 等级 → 标签色（未知等级回退中性色，同样为占位帧兜底） */
/** 等级 → 标签色：等级是品类枚举，统一中性（视觉方向规范） */
export function moduleLevelTagType(_level?: string): "info" {
  return "info";
}

/** 开关是否锁定：被摘包模块恒停用不可启用，内核模块不可关闭 */
export function isModuleLocked(row?: ModuleLockRow): boolean {
  return Boolean(row?.package_disabled) || row?.level === "core";
}

/**
 * 开关锁定原因对应的词条后缀：
 * - `packageDisabledLocked`：所属官方包被 PACKAGE_DISABLE 摘除；
 * - `coreLocked`：内核模块不可关闭。
 * 未锁定时返回空串（占位空行 `{}` 同样返回空串，避免拼出缺失词条）。
 */
export function moduleLockedTipKey(row?: ModuleLockRow): string {
  if (row?.package_disabled) return "packageDisabledLocked";
  if (row?.level === "core") return "coreLocked";
  return "";
}

/** 被摘包（PACKAGE_DISABLE）模块 id 集合：恒停用，不可经页面/草稿启用 */
export function packageDisabledIds(
  modules: Array<Pick<SystemModuleItem, "id" | "package_disabled">>
): Set<string> {
  return new Set(
    modules.filter(row => row.package_disabled).map(row => row.id)
  );
}

/** 预设对应的模块 id 集合（以后端下发的 module_ids 为准，并剔除被摘包模块） */
export function presetModuleIds(
  presets: Array<{ value: string; module_ids: string[] }>,
  preset: string,
  packageDisabled: Iterable<string> = []
): Set<string> {
  const blocked = new Set(packageDisabled);
  const ids = presets.find(item => item.value === preset)?.module_ids ?? [];
  return new Set(ids.filter(id => !blocked.has(id)));
}

/** 把「预设 + 启用集合」反推为 config.yml 同语义的增删项 */
export function buildModulePayload({
  preset,
  enabled,
  allIds,
  presets,
  packageDisabled = []
}: {
  preset: string;
  enabled: Set<string>;
  allIds: string[];
  presets: Array<{ value: string; module_ids: string[] }>;
  /** 被摘包模块 id：恒停用，不进入 enable/disable */
  packageDisabled?: Iterable<string>;
}): SystemModuleApplyPayload {
  const blocked = new Set(packageDisabled);
  const defaults = presetModuleIds(presets, preset, blocked);
  const mutableIds = allIds.filter(id => !blocked.has(id));
  return {
    preset,
    enable: mutableIds
      .filter(id => enabled.has(id) && !defaults.has(id))
      .sort(),
    disable: mutableIds
      .filter(id => defaults.has(id) && !enabled.has(id))
      .sort()
  };
}

/** 「期望启用集合」= 全量 - desired.disabled - 被摘包模块 */
export function desiredEnabledSet(
  payload: SystemModulesData | null,
  allIds: string[]
): Set<string> {
  const disabled = new Set(payload?.desired.disabled ?? []);
  const blocked = packageDisabledIds(payload?.modules ?? []);
  return new Set(allIds.filter(id => !disabled.has(id) && !blocked.has(id)));
}

/** 草稿 vs 当前生效配置的变更摘要（保存确认框用；纯函数便于单测） */
export function diffModuleDraft({
  data,
  draftPreset,
  draftEnabled,
  allIds
}: {
  data: SystemModulesData | null;
  draftPreset: string;
  draftEnabled: Set<string>;
  allIds: string[];
}) {
  if (!data) {
    return {
      presetChanged: false,
      from: "",
      to: draftPreset,
      enable: [] as string[],
      disable: [] as string[]
    };
  }
  const blocked = packageDisabledIds(data.modules ?? []);
  const currentEnabled = desiredEnabledSet(data, allIds);
  const mutableIds = allIds.filter(id => !blocked.has(id));
  return {
    presetChanged: data.desired.preset !== draftPreset,
    from: data.desired.preset,
    to: draftPreset,
    enable: mutableIds.filter(
      id => draftEnabled.has(id) && !currentEnabled.has(id)
    ),
    disable: mutableIds.filter(
      id => !draftEnabled.has(id) && currentEnabled.has(id)
    )
  };
}

/** 草稿是否偏离当前生效配置（按 config.yml 同语义载荷比对） */
export function isModuleDraftDirty({
  data,
  draftPreset,
  draftEnabled,
  allIds,
  presets
}: {
  data: SystemModulesData | null;
  draftPreset: string;
  draftEnabled: Set<string>;
  allIds: string[];
  presets: Array<{ value: string; module_ids: string[] }>;
}): boolean {
  if (!data) return false;
  const packageDisabled = packageDisabledIds(data.modules ?? []);
  const current = buildModulePayload({
    preset: data.desired.preset,
    enabled: desiredEnabledSet(data, allIds),
    allIds,
    presets,
    packageDisabled
  });
  const draft = buildModulePayload({
    preset: draftPreset,
    enabled: draftEnabled,
    allIds,
    presets,
    packageDisabled
  });
  return JSON.stringify(current) !== JSON.stringify(draft);
}

/** 初始化草稿（首载 / 保存 / 恢复基线后调用） */
export function initModuleDraft(payload: SystemModulesData) {
  const disabled = new Set(payload.desired.disabled);
  return {
    preset: payload.desired.preset,
    enabled: new Set(
      payload.modules
        .filter(row => !row.package_disabled && !disabled.has(row.id))
        .map(row => row.id)
    )
  };
}
