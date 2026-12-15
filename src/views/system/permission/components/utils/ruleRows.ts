import type { RulePreset } from "./ruleMeta";
import type { FieldRuleRow } from "./types";

/** 规则行 + 编辑器内部稳定身份（_rid 不回传表单值 / 试算 / 保存载荷） */
export interface EditableRule extends FieldRuleRow {
  _rid: number;
}

let sequence = 0;

function nextRuleId(): number {
  sequence += 1;
  return sequence;
}

/** 外部数据 → 可编辑行：按到达顺序分配稳定身份 */
export function withRuleIds(rules: FieldRuleRow[]): EditableRule[] {
  return rules.map(rule => ({ ...rule, _rid: nextRuleId() }));
}

/** 可编辑行 → 纯规则行（提交 / 试算用） */
export function stripRuleIds(rules: EditableRule[]): FieldRuleRow[] {
  return rules.map(({ _rid, ...rule }) => rule);
}

/** 追加规则（新增卡片提交） */
export function appendRule(
  rules: EditableRule[],
  draft: FieldRuleRow
): EditableRule[] {
  return [...rules, { ...draft, _rid: nextRuleId() }];
}

/** 按身份替换规则（编辑中的行在前序行被删/复制后仍是同一条） */
export function replaceRule(
  rules: EditableRule[],
  rid: number,
  draft: FieldRuleRow
): EditableRule[] {
  return rules.map(rule =>
    rule._rid === rid ? { ...draft, _rid: rid } : rule
  );
}

/** 按身份删除规则 */
export function removeRule(rules: EditableRule[], rid: number): EditableRule[] {
  return rules.filter(rule => rule._rid !== rid);
}

/** 按身份复制规则（副本紧随源行，各自持有独立身份） */
export function copyRule(rules: EditableRule[], rid: number): EditableRule[] {
  const index = rules.findIndex(rule => rule._rid === rid);
  if (index === -1) return rules;
  const copy = { ...rules[index], _rid: nextRuleId() };
  return [...rules.slice(0, index + 1), copy, ...rules.slice(index + 1)];
}

/** 空白规则（新增卡片 / 常用模板的初始值） */
export function emptyRule(type = "", match = ""): FieldRuleRow {
  return { table: "", field: "", match, type, value: "" };
}

/**
 * 常用模板落行：「全部数据」直接追加完整通配规则（同类已存在则不重复追加），
 * 其余模板只预置类型与匹配符，表与字段留给管理员选择。
 * 返回 null 表示该模板需要进入新增卡片（由调用方置编辑态）。
 */
export function appendPresetRule(
  rules: EditableRule[],
  preset: RulePreset
): EditableRule[] | null {
  if (!preset.wildcard) return null;
  if (rules.some(rule => rule.type === preset.type)) return rules;
  return appendRule(rules, {
    table: "*",
    field: "*",
    match: "all",
    exclude: false,
    type: preset.type,
    value: "*"
  });
}
