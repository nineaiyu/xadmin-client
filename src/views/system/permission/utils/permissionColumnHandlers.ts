import { computed, h, type Ref } from "vue";
import type { RecordType } from "plus-pro-components";
import type { FieldLookupItem, FieldRuleRow } from "../components/utils/types";
import ScopeSelect from "../components/ScopeSelect.vue";
import ModeSelect from "../components/ModeSelect.vue";
import RuleListEditor from "../components/RuleListEditor.vue";
import type { MenuScopeRow } from "../components/utils/menuScope";
import type { TreeResult } from "@/utils/tree";

export type LookupRows = Ref<TreeResult<RecordType>[]>;

/**
 * 列解析器上下文（与 RePlusPage 的 ColumnSpec 同形，做最小化声明）。
 * `column` 可缺失：键对应的元数据列只读时框架不会把它装进表单列集合
 * （如 `pk` 与统计列），解析器需按「本列不参与表单」处理。
 */
export type PermissionColumnCtx = {
  column?: Record<string, unknown> & { prop?: string };
  formValue?: Ref<RecordType>;
  rawRow?: RecordType;
  isAdd?: boolean;
};

/** 返回空值 = 该列不参与表单（框架跳过该键） */
export type PermissionColumnHandler = (
  ctx: PermissionColumnCtx
) => Record<string, unknown> | undefined;

/**
 * 自定义 renderField 不受 el-form 的 `disabled` 级联影响（plus-pro 只把列级
 * fieldProps 透传给渲染组件）。这里从第三个参数取列级 disabled，组件内部再叠加
 * el-form 的 disabled 上下文，保证只读弹层里的自定义控件同样不可交互。
 */
export const disabledByColumn = (props?: { fieldProps?: unknown }) => {
  const fieldProps = props?.fieldProps as { disabled?: boolean } | undefined;
  return fieldProps?.disabled === true;
};

/** 只读列：本列存在时从表单隐藏（列缺失时框架本就不会渲染） */
export const hideInForm: PermissionColumnHandler = ({ column }) => {
  if (!column) return undefined;
  column["hideInForm"] = true;
  return column;
};

/** 生效范围：全量菜单树接管该字段（清掉元数据派生的输入框 props） */
export function createMenuColumn(
  menuRows: Ref<MenuScopeRow[]>
): PermissionColumnHandler {
  return ({ column }) => {
    if (!column) return undefined;
    // 全量菜单树接管该字段后，元数据派生的输入框 props（maxlength / showWordLimit /
    // multiple）不再适用：plus-pro 会把 fieldProps 透传给渲染组件，而 ScopeSelect
    // 是多根节点结构，继承不了这些非 prop 属性（Vue 会告警）
    column["fieldProps"] = {};
    delete column["renderField"];
    column["hasLabel"] = true;
    column["renderField"] = (
      value: unknown,
      onChange: (val: unknown) => void,
      props?: { fieldProps?: unknown }
    ) =>
      h(ScopeSelect, {
        rows: menuRows,
        modelValue: (Array.isArray(value) ? value : []) as string[],
        disabled: disabledByColumn(props),
        "onUpdate:modelValue": onChange
      });
    return column;
  };
}

/** 且/或模式：规则条数联动（不足两条禁用切换） */
export function createModeColumn(): PermissionColumnHandler {
  /** 规则条数（表单值 Ref → 响应式计数，供「且/或」联动禁用） */
  const ruleCountOf = (formValue?: Ref<RecordType>) =>
    computed<number>(() => {
      const rules = (formValue?.value?.rules ?? []) as unknown[];
      return Array.isArray(rules) ? rules.length : 0;
    });

  return ({ column, formValue }) => {
    if (!column) return undefined;
    column["renderField"] = (
      value: unknown,
      onChange: (val: unknown) => void,
      props?: { fieldProps?: unknown }
    ) =>
      h(ModeSelect, {
        modelValue: value,
        ruleCount: ruleCountOf(formValue),
        disabled: disabledByColumn(props),
        "onUpdate:modelValue": onChange
      });
    return column;
  };
}

/** 规则编辑器：字段/值/匹配符候选注入 + 试算面板上下文（表单值 Ref 直传） */
export function createRulesColumn({
  fieldLookupsData,
  fieldLookupsRole,
  valuesData,
  matchTexts,
  menuContextOptions
}: {
  fieldLookupsData: LookupRows;
  fieldLookupsRole: LookupRows;
  valuesData: Ref<FieldLookupItem[]>;
  matchTexts: Ref<Record<string, string>>;
  menuContextOptions: Ref<{ value: string; label: string }[]>;
}): PermissionColumnHandler {
  return ({ column, formValue }) => {
    if (!column) return undefined;
    column["hasLabel"] = false;
    column["renderField"] = (
      value: unknown,
      onChange: (val: unknown) => void,
      props?: { fieldProps?: unknown }
    ) =>
      h(RuleListEditor, {
        class: ["w-full"],
        dataList: (value as FieldRuleRow[]) ?? [],
        valuesData: valuesData.value,
        matchTexts: matchTexts.value,
        ruleList: fieldLookupsData.value,
        fieldRuleList: fieldLookupsRole.value,
        menus: menuContextOptions.value,
        disabled: disabledByColumn(props),
        // 表单值 Ref：试算面板据此自动带入且/或模式与绑定菜单（草稿与保存同语义）
        formValue,
        onChange
      });
    return column;
  };
}
