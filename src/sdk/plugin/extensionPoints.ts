import { shallowRef, triggerRef } from "vue";
import type { Component } from "vue";
import { listRegisteredExtensions } from "./extensionRegistry";

/** 扩展点处理函数（同步或异步；参数与返回值由扩展点调用方约定） */
export type ExtensionPointHandler = (...args: unknown[]) => unknown;

/** 扩展点贡献项：按 `priority` 降序执行 / 渲染，`priority` 缺省 0 */
export interface ExtensionPointContribution {
  id: string;
  handler?: ExtensionPointHandler;
  component?: Component;
  priority?: number;
  version?: string;
  apiVersion?: string;
}

/** 解析后的贡献项（附带所属扩展 id，便于错误定位与结果归属） */
export interface ResolvedExtensionPointContribution extends ExtensionPointContribution {
  extensionId: string;
}

export interface ExtensionPointAdapterContext {
  pointId: string;
  pointVersion: string;
  contributionVersion: string;
  extensionId: string;
}

/** 旧主版本贡献适配器：返回适配后的贡献项（可只返回差异字段），返回 null 表示跳过 */
export interface ExtensionPointAdapter {
  (
    contribution: ExtensionPointContribution,
    context: ExtensionPointAdapterContext
  ): Partial<ExtensionPointContribution> | null;
}

export interface ExtensionPointDefinition {
  id: string;
  version?: string;
  description?: string;
  adapter?: ExtensionPointAdapter;
}

/** 注册扩展点时可声明的归属 */
export interface ExtensionPointRegisterOptions {
  /**
   * 拥有该扩展点的扩展 id。声明后，runtime 扩展卸载 / 重载时由加载器清理它注册的
   * 扩展点定义，入口模块重新求值再次注册才不会抛「扩展点已注册」；
   * 缺省表示宿主 / 静态注册，不随任何扩展清理。
   */
  owner?: string;
}

export interface ExtensionPointInvokeError {
  pointId: string;
  contributionId: string;
  extensionId: string;
  error: string;
}

export interface ExtensionPointInvokeSuccess<R = unknown> {
  contributionId: string;
  extensionId: string;
  value: R;
}

export interface ExtensionPointInvokeResult<R = unknown> {
  pointId: string;
  ok: boolean;
  results: Array<ExtensionPointInvokeSuccess<R>>;
  errors: ExtensionPointInvokeError[];
}

const EXTENSION_POINT_ID_PATTERN = /^[a-z][a-z0-9_.:-]*$/;
const DEFAULT_EXTENSION_POINT_VERSION = "1";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizePointContribution(
  raw: unknown,
  pointId: string,
  index: number
): ExtensionPointContribution {
  const where = `extensionPoints.${pointId}[${index}]`;
  const row = asRecord(raw);
  if (!row) {
    throw new Error(`extension 贡献项不合法：${where} 必须是对象`);
  }
  if (!isNonEmptyString(row.id)) {
    throw new Error(`extension 贡献项不合法：${where}.id 不能为空`);
  }
  if (row.handler !== undefined && typeof row.handler !== "function") {
    throw new Error(`extension 贡献项不合法：${where}.handler 必须是函数`);
  }
  if (
    row.component !== undefined &&
    (row.component === null ||
      (typeof row.component !== "object" &&
        typeof row.component !== "function"))
  ) {
    throw new Error(
      `extension 贡献项不合法：${where}.component 不存在或类型非法`
    );
  }
  if (row.handler === undefined && row.component === undefined) {
    throw new Error(
      `extension 贡献项不合法：${where} 必须提供 handler 或 component`
    );
  }
  if (
    row.priority !== undefined &&
    (typeof row.priority !== "number" || !Number.isFinite(row.priority))
  ) {
    throw new Error(`extension 贡献项不合法：${where}.priority 必须是有限数字`);
  }
  for (const field of ["version", "apiVersion"] as const) {
    if (row[field] !== undefined && !isNonEmptyString(row[field])) {
      throw new Error(
        `extension 贡献项不合法：${where}.${field} 必须是非空字符串`
      );
    }
  }
  const normalized: ExtensionPointContribution = { id: row.id };
  if (typeof row.handler === "function") {
    normalized.handler = row.handler as ExtensionPointHandler;
  }
  if (row.component !== undefined) {
    normalized.component = row.component as Component;
  }
  if (typeof row.priority === "number") normalized.priority = row.priority;
  if (typeof row.version === "string") normalized.version = row.version;
  if (typeof row.apiVersion === "string") {
    normalized.apiVersion = row.apiVersion;
  }
  return Object.freeze(normalized);
}

/** 校验并冻结 `contributions.extensionPoints`（按扩展点分组的贡献数组） */
export function normalizeExtensionPointContributions(
  raw: unknown
): Readonly<Record<string, readonly ExtensionPointContribution[]>> {
  const row = asRecord(raw);
  if (!row) {
    throw new Error("extension 贡献项不合法：extensionPoints 必须是对象");
  }
  const entries: Array<[string, readonly ExtensionPointContribution[]]> = [];
  for (const [pointId, list] of Object.entries(row)) {
    if (!EXTENSION_POINT_ID_PATTERN.test(pointId)) {
      throw new Error(
        `extension 贡献项不合法：extensionPoints 扩展点 id 不合法：${pointId}`
      );
    }
    if (!Array.isArray(list)) {
      throw new Error(
        `extension 贡献项不合法：extensionPoints.${pointId} 必须是数组`
      );
    }
    const seen = new Set<string>();
    const items = list.map((item, index) => {
      const contribution = normalizePointContribution(item, pointId, index);
      if (seen.has(contribution.id)) {
        throw new Error(
          `extension 贡献项不合法：extensionPoints.${pointId} 贡献 id 重复：${contribution.id}`
        );
      }
      seen.add(contribution.id);
      return contribution;
    });
    entries.push([pointId, Object.freeze(items)]);
  }
  return Object.freeze(Object.fromEntries(entries));
}

function normalizePointDefinition(raw: unknown): ExtensionPointDefinition {
  const row = asRecord(raw);
  if (!row) {
    throw new Error("扩展点定义不合法：必须是对象");
  }
  if (typeof row.id !== "string" || !EXTENSION_POINT_ID_PATTERN.test(row.id)) {
    throw new Error(
      `扩展点 id 不合法：${String(row.id)}（需匹配 ${EXTENSION_POINT_ID_PATTERN.source}）`
    );
  }
  if (row.version !== undefined && !isNonEmptyString(row.version)) {
    throw new Error("扩展点定义不合法：version 必须是非空字符串");
  }
  if (row.description !== undefined && typeof row.description !== "string") {
    throw new Error("扩展点定义不合法：description 必须是字符串");
  }
  if (row.adapter !== undefined && typeof row.adapter !== "function") {
    throw new Error("扩展点定义不合法：adapter 必须是函数");
  }
  const normalized: ExtensionPointDefinition = { id: row.id };
  if (typeof row.version === "string") normalized.version = row.version;
  if (typeof row.description === "string") {
    normalized.description = row.description;
  }
  if (typeof row.adapter === "function") {
    normalized.adapter = row.adapter as ExtensionPointAdapter;
  }
  return Object.freeze(normalized);
}

const extensionPoints = shallowRef(new Map<string, ExtensionPointDefinition>());
/** 扩展点 id → 归属扩展 id（仅带 owner 注册的扩展点有记录） */
const extensionPointOwners = new Map<string, string>();

/** 校验并冻结扩展点定义（纯函数，不写入注册表） */
export function defineExtensionPoint(
  def: ExtensionPointDefinition
): ExtensionPointDefinition {
  return normalizePointDefinition(def);
}

/** 注册扩展点（同 id 重复注册 fail-fast）；`options.owner` 记录归属，供扩展卸载 / 重载时清理 */
export function registerExtensionPoint(
  def: ExtensionPointDefinition,
  options: ExtensionPointRegisterOptions = {}
): void {
  const normalized = normalizePointDefinition(def);
  if (extensionPoints.value.has(normalized.id)) {
    throw new Error(`扩展点已注册：${normalized.id}`);
  }
  extensionPoints.value.set(normalized.id, normalized);
  if (options.owner) extensionPointOwners.set(normalized.id, options.owner);
  triggerRef(extensionPoints);
}

/** 注销扩展点（不存在则无操作，幂等）；归属记录一并清除 */
export function unregisterExtensionPoint(id: string): void {
  extensionPointOwners.delete(id);
  if (!extensionPoints.value.delete(id)) return;
  triggerRef(extensionPoints);
}

/**
 * 摘除某扩展拥有的全部扩展点定义，返回被摘除的定义快照（供重载失败时恢复）。
 * 幂等；未声明归属或属于其它扩展的扩展点不受影响。
 *
 * 供 runtime 加载器在卸载 / 重载入口前调用：入口模块在求值期会再次
 * `registerExtensionPoint`，不先摘除旧定义就会抛「扩展点已注册」。
 */
export function unregisterExtensionPointsByOwner(
  owner: string
): ExtensionPointDefinition[] {
  const removed: ExtensionPointDefinition[] = [];
  for (const [pointId, ownerId] of extensionPointOwners) {
    if (ownerId !== owner) continue;
    extensionPointOwners.delete(pointId);
    const def = extensionPoints.value.get(pointId);
    if (def) removed.push(def);
    extensionPoints.value.delete(pointId);
  }
  if (removed.length > 0) triggerRef(extensionPoints);
  return removed;
}

/**
 * 恢复被摘除的扩展点定义：先清掉该归属当前名下的定义（重载半途注册的残留），
 * 再按原归属逐个注册；单个恢复失败只告警，不向顶层抛错。
 */
export function restoreExtensionPointsByOwner(
  owner: string,
  defs: readonly ExtensionPointDefinition[]
): void {
  unregisterExtensionPointsByOwner(owner);
  for (const def of defs) {
    try {
      registerExtensionPoint(def, { owner });
    } catch (error) {
      console.warn(
        `[extensions] 扩展点 ${def.id} 恢复失败（归属 ${owner}）：${messageOf(error)}`
      );
    }
  }
}

/** 清空扩展点定义与归属记录（测试辅助） */
export function clearExtensionPoints(): void {
  extensionPointOwners.clear();
  if (extensionPoints.value.size === 0) return;
  extensionPoints.value.clear();
  triggerRef(extensionPoints);
}

/** 注册扩展前校验动态扩展点贡献 id 跨扩展唯一（冲突 fail-fast） */
export function assertNoExtensionPointConflicts(
  extensionId: string,
  points:
    Readonly<Record<string, readonly ExtensionPointContribution[]>> | undefined
): void {
  if (!points) return;
  const pointIds = Object.keys(points);
  if (pointIds.length === 0) return;
  for (const def of listRegisteredExtensions()) {
    const existing = def.contributions?.extensionPoints;
    if (!existing) continue;
    for (const pointId of pointIds) {
      const existingList = existing[pointId];
      if (!existingList) continue;
      for (const contribution of points[pointId]) {
        if (existingList.some(item => item.id === contribution.id)) {
          throw new Error(
            `extension 扩展点贡献 id 冲突：${pointId}#${contribution.id}` +
              `（已由扩展 ${def.id} 提供）`
          );
        }
      }
    }
  }
}

function parseMajorVersion(version: string): number | null {
  const match = /^v?(\d+)/.exec(version.trim());
  if (!match) return null;
  const major = Number(match[1]);
  return Number.isSafeInteger(major) ? major : null;
}

function warnPointContribution(message: string): void {
  console.warn(`[extensions] ${message}`);
}

function resolvePointContribution(
  pointId: string,
  pointDef: ExtensionPointDefinition | undefined,
  extensionId: string,
  contribution: ExtensionPointContribution
): ExtensionPointContribution | null {
  const declared = contribution.apiVersion ?? contribution.version;
  if (declared === undefined) return contribution;
  const pointVersion = pointDef?.version ?? DEFAULT_EXTENSION_POINT_VERSION;
  const pointMajor = parseMajorVersion(pointVersion);
  const contributionMajor = parseMajorVersion(declared);
  if (pointMajor === null || contributionMajor === null) {
    warnPointContribution(
      `扩展点 ${pointId} 贡献 ${extensionId}#${contribution.id} 版本无法解析，已跳过` +
        `（point=${pointVersion}，contribution=${declared}）`
    );
    return null;
  }
  if (pointMajor === contributionMajor) return contribution;
  if (!pointDef?.adapter) {
    warnPointContribution(
      `扩展点 ${pointId} 贡献 ${extensionId}#${contribution.id} 主版本不兼容，已跳过` +
        `（point=${pointVersion}，contribution=${declared}）`
    );
    return null;
  }
  try {
    const adapted = pointDef.adapter(contribution, {
      pointId,
      pointVersion,
      contributionVersion: declared,
      extensionId
    });
    if (adapted === null) {
      warnPointContribution(
        `扩展点 ${pointId} 贡献 ${extensionId}#${contribution.id} 适配结果为空，已跳过`
      );
      return null;
    }
    return normalizePointContribution(
      { ...contribution, ...adapted, id: adapted.id ?? contribution.id },
      pointId,
      0
    );
  } catch (error) {
    warnPointContribution(
      `扩展点 ${pointId} 贡献 ${extensionId}#${contribution.id} 适配失败，已跳过：${messageOf(error)}`
    );
    return null;
  }
}

/**
 * 某扩展点的全部生效贡献：按 `priority` 降序（缺省 0）、同优先级保持注册顺序。
 * 贡献版本（`apiVersion` 优先于 `version`）主版本与扩展点不同的，走扩展点适配器；
 * 无适配器 / 适配失败 / 版本无法解析时告警并跳过，不阻断其它贡献。
 */
export function getExtensionPointContributions(
  pointId: string
): ResolvedExtensionPointContribution[] {
  if (!isNonEmptyString(pointId)) return [];
  const pointDef = extensionPoints.value.get(pointId);
  const rows: Array<{ item: ResolvedExtensionPointContribution; seq: number }> =
    [];
  let seq = 0;
  for (const def of listRegisteredExtensions()) {
    const list = def.contributions?.extensionPoints?.[pointId];
    if (!list) continue;
    for (const contribution of list) {
      const resolved = resolvePointContribution(
        pointId,
        pointDef,
        def.id,
        contribution
      );
      if (!resolved) continue;
      rows.push({ item: { ...resolved, extensionId: def.id }, seq });
      seq += 1;
    }
  }
  return rows
    .sort(
      (a, b) => (b.item.priority ?? 0) - (a.item.priority ?? 0) || a.seq - b.seq
    )
    .map(({ item }) => ({ ...item }));
}

/**
 * 调用扩展点贡献：按优先级顺序依次执行带 `handler` 的贡献（同步 / 异步均 await）。
 * 单个贡献抛错只记录到 `errors` 并告警，不影响其它贡献；`ok` 表示无错误。
 */
export async function invokeExtensionPoint<R = unknown>(
  pointId: string,
  ...args: unknown[]
): Promise<ExtensionPointInvokeResult<R>> {
  const results: Array<ExtensionPointInvokeSuccess<R>> = [];
  const errors: ExtensionPointInvokeError[] = [];
  let contributions: ResolvedExtensionPointContribution[];
  try {
    contributions = getExtensionPointContributions(pointId);
  } catch (error) {
    errors.push({
      pointId,
      contributionId: "",
      extensionId: "",
      error: messageOf(error)
    });
    return { pointId, ok: false, results, errors };
  }
  for (const contribution of contributions) {
    if (typeof contribution.handler !== "function") continue;
    try {
      const value = (await contribution.handler(...args)) as R;
      results.push({
        contributionId: contribution.id,
        extensionId: contribution.extensionId,
        value
      });
    } catch (error) {
      const message = messageOf(error);
      warnPointContribution(
        `扩展点 ${pointId} 贡献 ${contribution.id}（扩展 ${contribution.extensionId}）执行失败：${message}`
      );
      errors.push({
        pointId,
        contributionId: contribution.id,
        extensionId: contribution.extensionId,
        error: message
      });
    }
  }
  return { pointId, ok: errors.length === 0, results, errors };
}
