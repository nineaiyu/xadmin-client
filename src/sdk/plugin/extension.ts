import type { Component } from "vue";
import {
  registerDetailRenderer,
  registerFormRenderer,
  registerSearchRenderer,
  unregisterRenderersByOwner
} from "@/components/RePlusPage";
import type { PlusColumnHandler } from "@/components/RePlusPage";
import {
  clearRegisteredExtensions,
  deleteRegisteredExtension,
  getRegisteredExtension,
  hasRegisteredExtension,
  listRegisteredExtensions,
  setRegisteredExtension
} from "./extensionRegistry";
import {
  assertNoExtensionPointConflicts,
  clearExtensionPoints,
  normalizeExtensionPointContributions
} from "./extensionPoints";
import type { ExtensionPointContribution } from "./extensionPoints";

// 查询 API 由轻量注册表模块提供并同源再导出（宿主壳层组件直接依赖该模块，
// 避免把 RePlusPage 桶拖进首屏闭包；SDK 公共面与函数引用保持不变）
export { getShellSlotContributions } from "./extensionRegistry";

// 动态扩展点：定义 / 注册 / 贡献查询 / 调用与版本兼容（同源再导出）
export {
  defineExtensionPoint,
  getExtensionPointContributions,
  invokeExtensionPoint,
  registerExtensionPoint,
  unregisterExtensionPoint
} from "./extensionPoints";
export type {
  ExtensionPointAdapter,
  ExtensionPointAdapterContext,
  ExtensionPointContribution,
  ExtensionPointDefinition,
  ExtensionPointHandler,
  ExtensionPointInvokeError,
  ExtensionPointInvokeResult,
  ExtensionPointInvokeSuccess,
  ResolvedExtensionPointContribution
} from "./extensionPoints";

/** 插件前端 SDK 协议版本（与后端 PLUGIN_SDK_VERSION 对齐） */
export const PLUGIN_SDK_VERSION = "1";

/** 元数据 input_type 渲染器贡献：可分别覆盖搜索 / 表单 / 详情三个面 */
export interface InputRendererContribution {
  inputType: string;
  search?: PlusColumnHandler;
  form?: PlusColumnHandler;
  detail?: PlusColumnHandler;
}

/** 宿主壳层插槽贡献：由宿主 `ExtensionSlot` 按槽位名渲染（如 navbar-actions） */
export interface ShellSlotContribution {
  slot: string;
  component: Component;
  order?: number;
}

export interface ExtensionContributions {
  inputRenderers?: readonly InputRendererContribution[];
  shellSlots?: readonly ShellSlotContribution[];
  extensionPoints?: Readonly<
    Record<string, readonly ExtensionPointContribution[]>
  >;
}

/** 页面组件：同步组件（对象 / 函数组件）或异步加载器（返回组件或 `{ default }` 模块） */
export type ExtensionPageComponent =
  Component | (() => Promise<Component | { default: Component }>);

/** 页面贡献：key 为宿主菜单 `component` 使用的组件路径片段，value 为页面组件或加载器 */
export type ExtensionPages = Readonly<Record<string, ExtensionPageComponent>>;

export interface ExtensionDefinition {
  id: string;
  name?: string;
  version?: string;
  contributions?: ExtensionContributions;
  /** runtime 扩展页面贡献：动态路由在静态页面未命中时按 component 片段回退查询 */
  pages?: ExtensionPages;
}

const EXTENSION_ID_PATTERN = /^[a-z][a-z0-9_-]*$/;
// 页面 key 为菜单 component 路径片段：禁止空串、前导斜杠 / ? / # 与路径穿越（..）
const EXTENSION_PAGE_KEY_PATTERN = /^[a-z0-9][a-z0-9_./:-]*$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function normalizeInputRenderers(
  raw: unknown
): readonly InputRendererContribution[] {
  if (!Array.isArray(raw)) {
    throw new Error("extension 贡献项不合法：inputRenderers 必须是数组");
  }
  const rows = raw.map((item, index) => {
    const row = asRecord(item);
    if (!row) {
      throw new Error(
        `extension 贡献项不合法：inputRenderers[${index}] 必须是对象`
      );
    }
    if (!isNonEmptyString(row.inputType)) {
      throw new Error(
        `extension 贡献项不合法：inputRenderers[${index}].inputType 不能为空`
      );
    }
    const normalized: InputRendererContribution = {
      inputType: row.inputType
    };
    if (row.search !== undefined) {
      normalized.search = row.search as PlusColumnHandler;
    }
    if (row.form !== undefined) {
      normalized.form = row.form as PlusColumnHandler;
    }
    if (row.detail !== undefined) {
      normalized.detail = row.detail as PlusColumnHandler;
    }
    return Object.freeze(normalized);
  });
  const declared = new Set<string>();
  for (const [index, row] of rows.entries()) {
    for (const kind of ["search", "form", "detail"] as const) {
      if (row[kind] === undefined) continue;
      const key = `${kind}:${row.inputType}`;
      if (declared.has(key)) {
        throw new Error(
          `extension 贡献项不合法：inputRenderers 重复声明 ${kind} 渲染器「${row.inputType}」（index ${index}）`
        );
      }
      declared.add(key);
    }
  }
  return Object.freeze(rows);
}

function normalizeShellSlots(raw: unknown): readonly ShellSlotContribution[] {
  if (!Array.isArray(raw)) {
    throw new Error("extension 贡献项不合法：shellSlots 必须是数组");
  }
  const rows = raw.map((item, index) => {
    const row = asRecord(item);
    if (!row) {
      throw new Error(
        `extension 贡献项不合法：shellSlots[${index}] 必须是对象`
      );
    }
    if (!isNonEmptyString(row.slot)) {
      throw new Error(
        `extension 贡献项不合法：shellSlots[${index}].slot 不能为空`
      );
    }
    const component = row.component;
    if (
      component === undefined ||
      component === null ||
      (typeof component !== "object" && typeof component !== "function")
    ) {
      throw new Error(
        `extension 贡献项不合法：shellSlots[${index}].component 不存在`
      );
    }
    if (
      row.order !== undefined &&
      (typeof row.order !== "number" || !Number.isFinite(row.order))
    ) {
      throw new Error(
        `extension 贡献项不合法：shellSlots[${index}].order 必须是有限数字`
      );
    }
    const normalized: ShellSlotContribution = {
      slot: row.slot,
      component: component as Component
    };
    if (typeof row.order === "number") normalized.order = row.order;
    return Object.freeze(normalized);
  });
  return Object.freeze(rows);
}

function normalizePages(raw: unknown): ExtensionPages | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("extension 定义不合法：pages 必须是对象");
  }
  const normalized: Record<string, ExtensionPageComponent> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (
      !isNonEmptyString(key) ||
      !EXTENSION_PAGE_KEY_PATTERN.test(key) ||
      key.includes("..")
    ) {
      throw new Error(
        `extension 定义不合法：pages 键不合法：${key}（需匹配 ${EXTENSION_PAGE_KEY_PATTERN.source} 且不含 ..）`
      );
    }
    if (
      value === undefined ||
      value === null ||
      (typeof value !== "object" && typeof value !== "function")
    ) {
      throw new Error(
        `extension 定义不合法：pages["${key}"] 必须是组件对象或加载函数`
      );
    }
    normalized[key] = value as ExtensionPageComponent;
  }
  return Object.freeze(normalized);
}

function normalizeContributions(
  raw: unknown
): ExtensionContributions | undefined {
  if (raw === undefined) return undefined;
  const row = asRecord(raw);
  if (!row) {
    throw new Error("extension 贡献项不合法：contributions 必须是对象");
  }
  const contributions: ExtensionContributions = {};
  if (row.inputRenderers !== undefined) {
    contributions.inputRenderers = normalizeInputRenderers(row.inputRenderers);
  }
  if (row.shellSlots !== undefined) {
    contributions.shellSlots = normalizeShellSlots(row.shellSlots);
  }
  if (row.extensionPoints !== undefined) {
    contributions.extensionPoints = normalizeExtensionPointContributions(
      row.extensionPoints
    );
  }
  return Object.freeze(contributions);
}

/** 校验并生成冻结副本；任何不合法形态都直接抛错，不触碰任何全局状态 */
function normalizeDefinition(def: unknown): ExtensionDefinition {
  const row = asRecord(def);
  if (!row) {
    throw new Error("extension 定义不合法：必须是对象");
  }
  if (typeof row.id !== "string" || !EXTENSION_ID_PATTERN.test(row.id)) {
    throw new Error(
      `extension id 不合法：${String(row.id)}（需匹配 ${EXTENSION_ID_PATTERN.source}）`
    );
  }
  if (row.name !== undefined && typeof row.name !== "string") {
    throw new Error("extension 定义不合法：name 必须是字符串");
  }
  if (row.version !== undefined && typeof row.version !== "string") {
    throw new Error("extension 定义不合法：version 必须是字符串");
  }
  const contributions = normalizeContributions(row.contributions);
  const pages = normalizePages(row.pages);
  const normalized: ExtensionDefinition = { id: row.id };
  if (typeof row.name === "string") normalized.name = row.name;
  if (typeof row.version === "string") normalized.version = row.version;
  if (contributions !== undefined) {
    normalized.contributions = contributions;
  }
  if (pages !== undefined) normalized.pages = pages;
  return Object.freeze(normalized);
}

/** 校验并冻结扩展定义（纯函数，不写入注册表） */
export function defineExtension(def: ExtensionDefinition): ExtensionDefinition {
  return normalizeDefinition(def);
}

/** 扩展贡献的渲染器归属：按扩展 id 隔离，冲突诊断与卸载清理都以此为准 */
function rendererOwnerOf(extensionId: string): string {
  return `extension:${extensionId}`;
}

/**
 * 注册扩展：先完整校验（含 id 重复），再写入注册表并把 `inputRenderers`
 * 应用到 RePlusPage 既有渲染器注册表（同源引用，不复制实现）。
 * 校验失败不留下任何半注册状态；渲染器归属带 owner 与代次，跨扩展占用同一
 * 渲染器会显式报错，并回滚本扩展已写入的渲染器层。
 */
export function registerExtension(def: ExtensionDefinition): void {
  const normalized = normalizeDefinition(def);
  if (hasRegisteredExtension(normalized.id)) {
    throw new Error(`extension 已注册：${normalized.id}`);
  }
  assertNoExtensionPointConflicts(
    normalized.id,
    normalized.contributions?.extensionPoints
  );
  const inputRenderers = normalized.contributions?.inputRenderers ?? [];
  const owner = rendererOwnerOf(normalized.id);
  try {
    for (const contribution of inputRenderers) {
      if (contribution.search) {
        registerSearchRenderer(contribution.inputType, contribution.search, {
          owner
        });
      }
      if (contribution.form) {
        registerFormRenderer(contribution.inputType, contribution.form, {
          owner
        });
      }
      if (contribution.detail) {
        registerDetailRenderer(contribution.inputType, contribution.detail, {
          owner
        });
      }
    }
    setRegisteredExtension(normalized);
  } catch (error) {
    unregisterRenderersByOwner(owner);
    throw error;
  }
}

export function getExtension(id: string): ExtensionDefinition | undefined {
  return getRegisteredExtension(id);
}

/** 已注册扩展的副本数组（保持注册顺序，调用方增删不影响注册表） */
export function listExtensions(): ExtensionDefinition[] {
  return listRegisteredExtensions();
}

/**
 * 从扩展注册表移除指定扩展（不存在则无操作），供 runtime 加载器版本切换 / 卸载使用。
 * 同时按 owner 撤销该扩展贡献的 inputRenderers，回落到内置 / 更早的注册层；
 * 已挂载的 `ExtensionSlot` 经注册表响应式更新。
 */
export function unregisterExtension(id: string): void {
  deleteRegisteredExtension(id);
  unregisterRenderersByOwner(rendererOwnerOf(id));
}

/** 清空扩展注册表、扩展点定义与全部扩展归属的渲染器（测试 / 热重载用） */
export function resetExtensions(): void {
  for (const extension of listRegisteredExtensions()) {
    unregisterRenderersByOwner(rendererOwnerOf(extension.id));
  }
  clearRegisteredExtensions();
  clearExtensionPoints();
}
