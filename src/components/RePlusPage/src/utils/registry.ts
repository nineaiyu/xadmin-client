import { searchFallbackRenderer } from "./renderers-search";
import { formFallbackRenderer } from "./renderers-form";
import { pickRenderers } from "./fieldTypeRegistry";
import type { PlusColumnHandler } from "./types";

/** 渲染器面：搜索 / 表单 / 详情（表格） */
export type RendererKind = "search" | "form" | "detail";

/**
 * 渲染器注册选项。
 *
 * `owner` 是注册归属（扩展贡献传 `extension:<id>`）：同一 (面, input_type) 只允许
 * 一个归属占用，跨归属注册会显式抛冲突；按归属即可整体清理该扩展的贡献。
 * 不传 owner 的调用保持旧语义（可覆盖内置 / 未归属注册），供业务侧直接注册。
 */
export interface RendererRegistrationOptions {
  owner?: string;
}

/** 一条活跃的渲染器注册记录（带归属与代次） */
export interface RendererRegistrationRecord {
  kind: RendererKind;
  inputType: string;
  owner?: string;
  generation: number;
  handler: PlusColumnHandler;
}

interface RendererLayer {
  handler: PlusColumnHandler;
  owner?: string;
  generation: number;
}

interface RendererSlot {
  /** 内置字段类型渲染器（fieldTypeRegistry 单一事实源），卸载后回落到它 */
  builtin?: PlusColumnHandler;
  /** 后注册层：后压入的先生效；同 owner 的新代次会替换旧层 */
  layers: RendererLayer[];
}

function seed(kind: RendererKind): Map<string, RendererSlot> {
  const table = new Map<string, RendererSlot>();
  for (const [inputType, handler] of Object.entries(pickRenderers(kind))) {
    table.set(inputType, { builtin: handler, layers: [] });
  }
  return table;
}

const rendererTables: Record<RendererKind, Map<string, RendererSlot>> = {
  search: seed("search"),
  form: seed("form"),
  detail: seed("detail")
};

const RENDERER_KINDS: readonly RendererKind[] = ["search", "form", "detail"];

/** 全局单调递增代次：每次注册 +1，记录到注册层上，冲突诊断与按代次清理可用 */
let generationCounter = 0;

function currentHandler(
  kind: RendererKind,
  inputType: string
): PlusColumnHandler | undefined {
  const slot = rendererTables[kind].get(inputType);
  if (!slot) return undefined;
  return slot.layers.length > 0
    ? slot.layers[slot.layers.length - 1].handler
    : slot.builtin;
}

function register(
  kind: RendererKind,
  inputType: string,
  handler: PlusColumnHandler,
  options?: RendererRegistrationOptions
): number {
  const owner = options?.owner;
  const table = rendererTables[kind];
  let slot = table.get(inputType);
  if (!slot) {
    slot = { layers: [] };
    table.set(inputType, slot);
  }
  // 归属冲突：该 slot 已有其他 owner 的活跃注册 → 显式报错，绝不静默覆盖
  const conflict = slot.layers.find(
    layer => layer.owner !== undefined && layer.owner !== owner
  );
  if (conflict) {
    throw new Error(
      `渲染器注册冲突：${kind} 渲染器「${inputType}」已被 ${conflict.owner} 注册，无法由 ${owner ?? "未归属调用"} 覆盖`
    );
  }
  // 同 owner 再次注册视为该归属的新代次：替换旧层，保持「后注册生效」
  if (owner !== undefined) {
    slot.layers = slot.layers.filter(layer => layer.owner !== owner);
  }
  const generation = ++generationCounter;
  slot.layers.push({ handler, owner, generation });
  return generation;
}

/** 注册/覆盖搜索列渲染器，返回本次注册代次 */
export function registerSearchRenderer(
  inputType: string,
  handler: PlusColumnHandler,
  options?: RendererRegistrationOptions
): number {
  return register("search", inputType, handler, options);
}

/** 注册/覆盖表单列（新增/编辑）渲染器，返回本次注册代次 */
export function registerFormRenderer(
  inputType: string,
  handler: PlusColumnHandler,
  options?: RendererRegistrationOptions
): number {
  return register("form", inputType, handler, options);
}

/** 注册/覆盖详情/表格列渲染器，返回本次注册代次 */
export function registerDetailRenderer(
  inputType: string,
  handler: PlusColumnHandler,
  options?: RendererRegistrationOptions
): number {
  return register("detail", inputType, handler, options);
}

/**
 * 按归属清理渲染器（可限定只清 `generation <= upToGeneration` 的旧代次，
 * 避免过期卸载误删同一归属的新代次注册）。返回被移除的注册层数。
 */
export function unregisterRenderersByOwner(
  owner: string,
  upToGeneration?: number
): number {
  if (owner === "") return 0;
  let removed = 0;
  for (const table of Object.values(rendererTables)) {
    for (const [inputType, slot] of table) {
      const before = slot.layers.length;
      slot.layers = slot.layers.filter(
        layer =>
          !(
            layer.owner === owner &&
            (upToGeneration === undefined || layer.generation <= upToGeneration)
          )
      );
      removed += before - slot.layers.length;
      if (slot.layers.length === 0 && slot.builtin === undefined) {
        table.delete(inputType);
      }
    }
  }
  return removed;
}

/** 列出活跃的渲染器注册记录（带 owner/generation，按代次升序），诊断与测试用 */
export function listRendererRegistrations(
  kind?: RendererKind
): RendererRegistrationRecord[] {
  const kinds = kind === undefined ? RENDERER_KINDS : [kind];
  const records: RendererRegistrationRecord[] = [];
  for (const currentKind of kinds) {
    for (const [inputType, slot] of rendererTables[currentKind]) {
      for (const layer of slot.layers) {
        const record: RendererRegistrationRecord = {
          kind: currentKind,
          inputType,
          generation: layer.generation,
          handler: layer.handler
        };
        if (layer.owner !== undefined) record.owner = layer.owner;
        records.push(record);
      }
    }
  }
  return records.sort((a, b) => a.generation - b.generation);
}

/** 获取搜索列渲染器，无匹配时回退到 default 分支行为 */
export function getSearchRenderer(inputType: string): PlusColumnHandler {
  return currentHandler("search", inputType) ?? searchFallbackRenderer;
}

/** 获取表单列渲染器，无匹配时回退到 default 分支行为 */
export function getFormRenderer(inputType: string): PlusColumnHandler {
  return currentHandler("form", inputType) ?? formFallbackRenderer;
}

/** 获取详情/表格列渲染器，无匹配时返回 undefined（不配置，与原行为一致） */
export function getDetailRenderer(
  inputType: string
): PlusColumnHandler | undefined {
  return currentHandler("detail", inputType);
}
