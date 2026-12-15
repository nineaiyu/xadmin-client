<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormDisabled } from "element-plus";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import AddFill from "~icons/ri/add-circle-line";
import RuleEditForm from "./RuleEditForm.vue";
import RuleRowItem from "./RuleRowItem.vue";
import TrialPanel from "./TrialPanel.vue";
import { useRuleListEditor } from "./useRuleListEditor";
import { RULE_PRESETS, ruleTypeOption, ruleValueInput } from "./utils/ruleMeta";
import {
  buildFieldIndex,
  describeRule,
  type RuleDescribeContext
} from "./utils/ruleSummary";
import type {
  FieldLookupItem,
  FieldLookupNode,
  FieldRuleRow
} from "./utils/types";

defineOptions({ name: "PermissionRuleListEditor" });

interface Props {
  dataList?: FieldRuleRow[];
  valuesData?: FieldLookupItem[];
  /** 数据权限字段树（试算模型候选 + 字段中文名） */
  ruleList?: FieldLookupNode[];
  /** 字段权限注册表（ROLE）树：字段试算草稿候选 */
  fieldRuleList?: FieldLookupNode[];
  /** 菜单上下文候选（试算用） */
  menus?: Array<{ value: string; label: string }>;
  /** 当前表单值（试算读 mode_type / menu，保证草稿与保存同语义） */
  formValue?: unknown;
  /** 匹配符中文文案（后端 choices 下发，与预览解码同源） */
  matchTexts?: Record<string, string>;
  /** 列级只读（表单 el-form 的 disabled 由 useFormDisabled 叠加） */
  disabled?: boolean;
}

const props = withDefaults(defineProps<Props>(), {
  dataList: () => [],
  valuesData: () => [],
  ruleList: () => [],
  fieldRuleList: () => [],
  menus: () => [],
  matchTexts: () => ({}),
  // Boolean 缺省用 undefined：让 useFormDisabled 的 el-form 级联可落到 form.disabled
  disabled: undefined
});
const emit = defineEmits<{ change: [rules: FieldRuleRow[]] }>();

const { t } = useI18n();
/** el-form 的 disabled 级联：自定义 renderField 组件不自动继承，这里显式接入 */
const formDisabled = useFormDisabled();
const disabledState = computed(() => props.disabled || formDisabled.value);

// 行状态与行操作（编辑身份 / 草稿 / 与表单值同步）见 useRuleListEditor
const {
  rules,
  editingRid,
  creating,
  draft,
  plainRules,
  isEditing,
  handleAdd,
  handleEdit,
  handleCopy,
  handleRemove,
  resetEditing: handleCancelEdit,
  handleSubmitEdit,
  applyPreset
} = useRuleListEditor({
  dataList: () => props.dataList,
  disabled: disabledState,
  onChange: payload => emit("change", payload)
});

/** 字段索引：`表.字段` → 中文标签 */
const fieldIndex = computed(() => buildFieldIndex(props.ruleList));

/** 取值方式可读名：优先「过滤语义」文案（hint），回退选项标签 */
function typeLabel(type?: string): string {
  const item = ruleTypeOption(props.valuesData, type);
  return item?.hint || item?.label || type || "";
}

function matchLabel(match?: string): string {
  return props.matchTexts[match ?? ""] ?? match ?? "";
}

function humanizeSeconds(seconds: number): string {
  const abs = Math.abs(seconds) || 0;
  const unit =
    abs !== 0 && abs % 86400 === 0
      ? String(86400)
      : abs !== 0 && abs % 3600 === 0
        ? String(3600)
        : String(60);
  return t("systemPermission.editor.secondsValue", {
    count: abs / Number(unit),
    unit: t(`systemPermission.editor.secondsUnit.${unit}`)
  });
}

const describeCtx = computed<RuleDescribeContext>(() => ({
  fieldLabel: (table, field) => {
    if (table === "*" && field === "*") {
      return t("systemPermission.editor.anyField");
    }
    const label = fieldIndex.value.get(`${table}.${field}`);
    if (label) return label;
    return field === "*"
      ? t("systemPermission.editor.anyField")
      : `${table}.${field}`;
  },
  tableLabel: table =>
    !table || table === "*"
      ? t("systemPermission.editor.anyTable")
      : (fieldIndex.value.get(String(table)) ?? String(table)),
  typeLabel,
  matchLabel,
  objectText: count =>
    t("systemPermission.editor.summaryObjectCount", { count }),
  secondsText: seconds => humanizeSeconds(seconds),
  valueText: value => String(value ?? ""),
  allText: t("systemPermission.editor.summaryAll"),
  includeText: t("systemPermission.editor.summaryInclude"),
  excludeText: t("systemPermission.editor.summaryExclude")
}));

function describe(rule: FieldRuleRow): string {
  const option = ruleTypeOption(props.valuesData, rule.type);
  return describeRule(
    rule,
    ruleValueInput(rule.type, option),
    describeCtx.value
  );
}
</script>

<template>
  <section class="rule-editor">
    <header class="rule-editor-head">
      <div class="flex items-center gap-2">
        <span class="rule-editor-title">{{ t("systemPermission.rules") }}</span>
        <el-tag round size="small" type="info">{{ rules.length }}</el-tag>
        <el-popover :width="380" placement="bottom-start" trigger="click">
          <div class="rule-notes">
            <p>{{ t("systemPermission.notes.rules") }}</p>
            <p>{{ t("systemPermission.notes.priority") }}</p>
            <p>{{ t("systemPermission.notes.scope") }}</p>
          </div>
          <template #reference>
            <el-button link size="small" type="primary">
              {{ t("systemPermission.notes.title") }}
            </el-button>
          </template>
        </el-popover>
      </div>
      <el-button
        v-if="!creating && editingRid === null"
        data-testid="rule-add"
        :icon="useRenderIcon(AddFill)"
        size="small"
        type="primary"
        :disabled="disabledState"
        @click="handleAdd"
      >
        {{ t("systemPermission.editor.addRule") }}
      </el-button>
    </header>

    <div class="rule-editor-presets">
      <span class="rule-editor-preset-label">{{
        t("systemPermission.presets")
      }}</span>
      <el-button
        v-for="preset in RULE_PRESETS"
        :key="preset.key"
        plain
        size="small"
        :disabled="disabledState"
        @click="applyPreset(preset)"
      >
        {{ t(`systemPermission.preset_${preset.key}`) }}
      </el-button>
    </div>

    <div v-if="rules.length || creating" class="rule-list">
      <RuleRowItem
        v-for="(rule, index) in rules"
        :key="rule._rid"
        :rule="rule"
        :index="index + 1"
        :summary="describe(rule)"
        :type-label="typeLabel(rule.type)"
        :editing="isEditing(rule)"
        :draft="draft"
        :rule-list="ruleList"
        :values-data="valuesData"
        :disabled="disabledState"
        @edit="handleEdit(rule)"
        @copy="handleCopy(rule)"
        @remove="handleRemove(rule)"
        @cancel="handleCancelEdit"
        @submit="handleSubmitEdit"
        @update:draft="draft = $event"
      />

      <div v-if="creating" class="rule-row is-editing">
        <RuleEditForm
          :key="`new-${rules.length}`"
          :field-lookups-data="ruleList"
          :model-value="draft"
          :values-data="valuesData"
          @cancel="handleCancelEdit"
          @submit="handleSubmitEdit"
          @update:model-value="draft = $event"
        />
      </div>
    </div>

    <ReEmpty
      v-else
      :description="t('systemPermission.editor.emptyRules')"
      :image-size="72"
    />

    <!-- 即时试算：用当前未保存的规则草稿验证影响面（不落库） -->
    <TrialPanel
      :field-rule-list="fieldRuleList"
      :form-value="formValue"
      :menus="menus"
      :rule-list="ruleList"
      :rules="plainRules"
    />
  </section>
</template>

<style lang="scss" scoped>
.rule-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.rule-editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rule-editor-title {
  font-size: var(--el-font-size-base);
  font-weight: var(--font-weight-semibold);
  color: var(--el-text-color-primary);
}

.rule-editor-presets {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.rule-editor-preset-label {
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-secondary);
}

.rule-notes p {
  margin: 0 0 var(--space-2);
  font-size: var(--el-font-size-small);
  line-height: var(--line-height-relaxed);
  color: var(--el-text-color-regular);
}

.rule-notes p:last-child {
  margin-bottom: 0;
}

.rule-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.rule-row {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2-5) var(--space-3);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-lg);
  transition: border-color var(--duration-fast) var(--ease-standard);
}

.rule-row:hover {
  border-color: var(--el-color-primary-light-5);
}

.rule-row.is-editing {
  display: block;
  padding: 0;
  background: transparent;
  border: none;
}
</style>
