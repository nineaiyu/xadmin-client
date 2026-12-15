import type { ComputedRef, Ref } from "vue";
import type { RulePreset } from "./ruleMeta";
import {
  appendPresetRule,
  appendRule,
  copyRule,
  emptyRule,
  removeRule,
  replaceRule,
  type EditableRule
} from "./ruleRows";
import type { FieldRuleRow } from "./types";

/** 规则列表的行状态（由宿主组合式持有，操作函数只做状态变更） */
export interface RuleListState {
  rules: Ref<EditableRule[]>;
  editingRid: Ref<number | null>;
  creating: Ref<boolean>;
  draft: Ref<FieldRuleRow>;
  disabled: Ref<boolean> | ComputedRef<boolean>;
}

/**
 * 规则列表的行操作（纯状态变更，不触达 DOM / 请求）：
 * 新增卡片、行编辑、复制、删除、提交与常用模板落行。
 * 只读态下一律忽略操作（列级 disabled 或 el-form 级联）。
 */
export function createRuleListOps(state: RuleListState) {
  const { rules, editingRid, creating, draft, disabled } = state;

  const isEditing = (rule: EditableRule) => editingRid.value === rule._rid;

  /** 退出编辑态（取消 / 提交 / 编辑行被删除都走这里） */
  function resetEditing() {
    editingRid.value = null;
    creating.value = false;
  }

  function handleAdd() {
    if (disabled.value) return;
    draft.value = emptyRule();
    creating.value = true;
    editingRid.value = null;
  }

  function handleEdit(rule: EditableRule) {
    if (disabled.value) return;
    const { _rid, ...source } = rule;
    draft.value = source;
    editingRid.value = _rid;
    creating.value = false;
  }

  function handleCopy(rule: EditableRule) {
    if (disabled.value) return;
    rules.value = copyRule(rules.value, rule._rid);
  }

  function handleRemove(rule: EditableRule) {
    if (disabled.value) return;
    rules.value = removeRule(rules.value, rule._rid);
    // 编辑中的行被删除：草稿随之作废，避免提交时覆盖到别的规则
    if (isEditing(rule)) resetEditing();
  }

  function handleSubmitEdit() {
    if (disabled.value) return;
    if (creating.value) rules.value = appendRule(rules.value, draft.value);
    else if (editingRid.value !== null) {
      rules.value = replaceRule(rules.value, editingRid.value, draft.value);
    }
    resetEditing();
  }

  /** 常用模板：「全部数据」直接落行，其余进入新增卡片 */
  function applyPreset(preset: RulePreset) {
    if (disabled.value) return;
    const withWildcard = appendPresetRule(rules.value, preset);
    if (withWildcard) {
      rules.value = withWildcard;
      return;
    }
    draft.value = emptyRule(preset.type, preset.match);
    creating.value = true;
    editingRid.value = null;
  }

  return {
    isEditing,
    resetEditing,
    handleAdd,
    handleEdit,
    handleCopy,
    handleRemove,
    handleSubmitEdit,
    applyPreset
  };
}
