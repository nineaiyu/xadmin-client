import { h } from "vue";
import { ElInputNumber, ElOption, ElSelect, ElSwitch } from "element-plus";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import RuleLevelsField from "../components/RuleLevelsField.vue";
import RulePathsEditor from "../components/RulePathsEditor.vue";
import ApprovalRuleImpactField from "../components/ApprovalRuleImpactField.vue";
import type { RuleImpactDraft } from "./ruleFormColumns";

type TFunction = ReturnType<typeof useI18n>["t"];
type ColumnHandler = (arg: { column: RecordType }) => RecordType;

/** 限定方法候选项（与后端 RULE_METHODS 白名单同源；空清单 = 不限方法） */
const METHOD_OPTIONS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
  "HEAD"
];

const FULL_WIDTH_COL_PROPS = { xs: 24, sm: 24, md: 24, lg: 24, xl: 24 };

/** `path_patterns` 列：接口清单勾选 + 自定义正则编辑器 */
export function pathPatternsColumn(
  t: TFunction,
  draft: RuleImpactDraft
): ColumnHandler {
  return ({ column }) => {
    column.label = t("approvalRule.formPaths");
    column.renderField = (value: unknown, onChange: (value: unknown) => void) =>
      h(RulePathsEditor, {
        modelValue: (value as string[] | undefined) ?? [],
        "onUpdate:modelValue": (next: string[]) => {
          draft.path_patterns = next;
          onChange(next);
        }
      });
    column.colProps = FULL_WIDTH_COL_PROPS;
    return column;
  };
}

/** `methods` 列：固定候选多选，选中值同步进草稿 */
export function methodsColumn(
  t: TFunction,
  draft: RuleImpactDraft
): ColumnHandler {
  return ({ column }) => {
    column.label = t("approvalRule.formMethods");
    column.renderField = (value: unknown, onChange: (value: unknown) => void) =>
      h(
        ElSelect,
        {
          modelValue: (value as string[] | undefined) ?? [],
          multiple: true,
          clearable: true,
          collapseTags: true,
          collapseTagsTooltip: true,
          placeholder: t("approvalRule.methodsPlaceholder"),
          // 可访问名：EP 的 el-select 内层 combobox 拿不到 el-form-item 的标签关联
          ariaLabel: t("approvalRule.formMethods"),
          class: "w-full",
          "onUpdate:modelValue": (next: string[]) => {
            draft.methods = next;
            onChange(next);
          }
        },
        () =>
          METHOD_OPTIONS.map(method =>
            h(ElOption, { key: method, label: method, value: method })
          )
      );
    column.colProps = FULL_WIDTH_COL_PROPS;
    return column;
  };
}

/** `priority` 列：数字输入，空值归一为 0 */
export function priorityColumn(draft: RuleImpactDraft): ColumnHandler {
  return ({ column }) => {
    column.renderField = (value: unknown, onChange: (value: unknown) => void) =>
      h(ElInputNumber, {
        modelValue: Number(value ?? 0),
        min: 0,
        class: "w-full",
        "onUpdate:modelValue": (next: number | undefined) => {
          draft.priority = Number(next ?? 0) || 0;
          onChange(next);
        }
      });
    return column;
  };
}

/** `is_active` 列：开关，缺省视为启用 */
export function activeColumn(draft: RuleImpactDraft): ColumnHandler {
  return ({ column }) => {
    column.renderField = (value: unknown, onChange: (value: unknown) => void) =>
      h(ElSwitch, {
        modelValue: value !== false,
        "onUpdate:modelValue": (next: string | number | boolean) => {
          const active = Boolean(next);
          draft.is_active = active;
          onChange(active);
        }
      });
    return column;
  };
}

/** `levels` 列：嵌套级次子表编辑器（值直接透传给表单） */
export function levelsColumn(t: TFunction): ColumnHandler {
  return ({ column }) => {
    column.label = t("approvalRule.levels");
    column.renderField = (value: unknown, onChange: (value: unknown) => void) =>
      h(RuleLevelsField, {
        modelValue: (value as RecordType[] | undefined) ?? [],
        "onUpdate:modelValue": onChange
      });
    column.colProps = FULL_WIDTH_COL_PROPS;
    return column;
  };
}

/** `impact_preview` 列：读取实时草稿与预览权限，不是接口字段 */
export function impactColumn(
  t: TFunction,
  draft: RuleImpactDraft,
  canPreview: boolean
): ColumnHandler {
  return ({ column }) => {
    column.label = t("approvalRule.impactTitle");
    column.colProps = FULL_WIDTH_COL_PROPS;
    column.renderField = () =>
      h(ApprovalRuleImpactField, { draft, allowed: canPreview });
    return column;
  };
}
