import { computed, ref, watch, type ComputedRef } from "vue";
import { createRuleListOps } from "./utils/ruleListOps";
import {
  emptyRule,
  stripRuleIds,
  withRuleIds,
  type EditableRule
} from "./utils/ruleRows";
import type { FieldRuleRow } from "./utils/types";

/**
 * 规则列表的状态接线（自 RuleListEditor 抽出，行为不变）：行身份、编辑草稿、
 * 与表单值的双向同步守卫。行操作见 utils/ruleListOps，
 * 摘要文案与只读态由宿主组件负责（依赖 i18n 与字段索引）。
 */
export function useRuleListEditor({
  dataList,
  disabled,
  onChange
}: {
  /** 外部表单值读取（逐次求值，跟随表单变化） */
  dataList: () => FieldRuleRow[];
  /** 只读态（列级 disabled 与 el-form 级联的合成结果） */
  disabled: ComputedRef<boolean>;
  /** 规则变化上抛（回写表单值） */
  onChange: (rules: FieldRuleRow[]) => void;
}) {
  const rules = ref<EditableRule[]>([]);
  const editingRid = ref<number | null>(null);
  const creating = ref(false);
  const draft = ref<FieldRuleRow>(emptyRule());

  /**
   * 与表单值的双向同步守卫：外部回写的值与上次上抛的一致时不再重置内部状态，
   * 避免「emit → 表单值更新 → props 变化 → 再 emit」的循环（编辑态会被打断）。
   */
  let lastEmitted = "";

  watch(
    dataList,
    value => {
      const next = withRuleIds(value ?? []);
      if (JSON.stringify(stripRuleIds(next)) === lastEmitted) return;
      // 外部整体替换：旧身份作废，编辑中的草稿不能落到新数据上
      rules.value = next;
      editingRid.value = null;
      creating.value = false;
    },
    { immediate: true }
  );

  watch(
    rules,
    value => {
      const payload = stripRuleIds(value);
      lastEmitted = JSON.stringify(payload);
      onChange(payload);
    },
    { deep: true }
  );

  const ops = createRuleListOps({
    rules,
    editingRid,
    creating,
    draft,
    disabled
  });

  return {
    rules,
    editingRid,
    creating,
    draft,
    plainRules: computed(() => stripRuleIds(rules.value)),
    ...ops
  };
}
