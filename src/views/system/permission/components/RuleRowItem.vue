<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import EditPen from "~icons/ep/edit-pen";
import CopyDocument from "~icons/ri/file-copy-line";
import Delete from "~icons/ep/delete";
import RuleEditForm from "./RuleEditForm.vue";
import type { EditableRule } from "./utils/ruleRows";
import type {
  FieldLookupItem,
  FieldLookupNode,
  FieldRuleRow
} from "./utils/types";

/**
 * 单条规则行（自 RuleListEditor 抽出）：摘要 + 行内操作，编辑态时原位换成
 * 规则编辑表单。DOM 与其上的测试标识保持不变（`.rule-row` /
 * `data-testid="rule-row"`），行壳样式仍由宿主组件的 `.rule-row` 提供。
 */
defineOptions({ name: "PermissionRuleRow" });

interface Props {
  rule: EditableRule;
  /** 行序号（从 1 开始展示） */
  index: number;
  /** 规则摘要文案（宿主组件按字段索引与 i18n 计算） */
  summary: string;
  /** 取值方式可读名 */
  typeLabel: string;
  /** 是否处于编辑态（编辑态渲染 RuleEditForm） */
  editing: boolean;
  /** 编辑中的草稿（编辑态回填与保存都走它） */
  draft: FieldRuleRow;
  /** 数据权限字段树（编辑表单的过滤对象候选） */
  ruleList?: FieldLookupNode[];
  /** 规则类型选项（后端 choices 下发） */
  valuesData?: FieldLookupItem[];
  /** 只读态（只读时行内操作与表单禁用） */
  disabled?: boolean;
}

withDefaults(defineProps<Props>(), {
  ruleList: () => [],
  valuesData: () => [],
  disabled: false
});

const emit = defineEmits<{
  edit: [];
  copy: [];
  remove: [];
  cancel: [];
  submit: [];
  "update:draft": [rule: FieldRuleRow];
}>();

const { t } = useI18n();
</script>

<template>
  <div
    class="rule-row"
    data-testid="rule-row"
    :class="{ 'is-editing': editing }"
  >
    <RuleEditForm
      v-if="editing"
      :key="rule._rid"
      :field-lookups-data="ruleList"
      :model-value="draft"
      :values-data="valuesData"
      @cancel="emit('cancel')"
      @submit="emit('submit')"
      @update:model-value="emit('update:draft', $event)"
    />
    <template v-else>
      <div class="rule-row-main">
        <span class="rule-row-index">{{ index }}</span>
        <span class="rule-row-summary">{{ summary }}</span>
        <el-tag effect="plain" size="small">{{ typeLabel }}</el-tag>
      </div>
      <div class="rule-row-actions">
        <el-button
          :aria-label="t('buttons.edit')"
          :icon="useRenderIcon(EditPen)"
          link
          size="small"
          type="primary"
          :disabled="disabled"
          @click="emit('edit')"
        />
        <el-button
          v-tippy="t('systemPermission.copyRule')"
          :aria-label="t('systemPermission.copyRule')"
          :icon="useRenderIcon(CopyDocument)"
          link
          size="small"
          type="primary"
          :disabled="disabled"
          @click="emit('copy')"
        />
        <el-popconfirm
          :title="t('buttons.confirmDelete')"
          @confirm="emit('remove')"
        >
          <template #reference>
            <el-button
              :aria-label="t('buttons.delete')"
              :icon="useRenderIcon(Delete)"
              link
              size="small"
              type="danger"
              :disabled="disabled"
            />
          </template>
        </el-popconfirm>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.rule-row-main {
  display: flex;
  gap: var(--space-2-5);
  align-items: center;
  min-width: 0;
}

.rule-row-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  font-size: var(--el-font-size-extra-small);
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
  border-radius: 50%;
}

.rule-row-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--el-font-size-small);
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.rule-row-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
}
</style>
