<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { TrialResult } from "@/api/types/permission-preview";
import {
  ReReadonlyTable,
  type ReadonlyColumn
} from "@/components/ReReadonlyTable";

defineOptions({ name: "TrialResultPanel" });

/**
 * 数据权限试算结果展示（配置页「即时试算」与用户预览「数据权限试算」共用）：
 * 命中行数 + 草稿标记 + 耗时 + 样本行 + 生效授权诊断 + 最终 SQL（只读）。
 */
const props = withDefaults(
  defineProps<{
    result: TrialResult;
    /** 是否展示草稿标记（配置页试算为草稿场景；用户预览为已保存配置，不展示） */
    showDraft?: boolean;
    /** 规则已变化（配置页）：提示重新试算，避免误读旧结果 */
    stale?: boolean;
  }>(),
  { showDraft: false, stale: false }
);

const { t } = useI18n();

const KIND_TAG_TYPES = {
  all: "success",
  condition: "primary",
  deny: "danger",
  none: "info"
} as const;

const sourceTexts = computed<Record<string, string>>(() => ({
  personal: t("permissionPreview.sourcePersonal"),
  dept: t("permissionPreview.sourceDept"),
  draft: t("permissionPreview.sourceDraft")
}));

/** 诊断类型 tag 色（未知类型回退 info） */
const kindTagType = (kind: string) =>
  KIND_TAG_TYPES[kind as keyof typeof KIND_TAG_TYPES] ?? "info";

const kindTexts = computed<Record<string, string>>(() => ({
  all: t("permissionPreview.kindAll"),
  condition: t("permissionPreview.kindCondition"),
  deny: t("permissionPreview.kindDeny"),
  none: t("permissionPreview.kindNone")
}));

/** 本次试算实际使用的数据范围口径 */
const scopeModeTexts = computed<Record<string, string>>(() => ({
  exact: t("permissionPreview.scopeModeExact"),
  list: t("permissionPreview.scopeModeList"),
  generic: t("permissionPreview.scopeModeGeneric")
}));

/** 旧后端不返回 selected 时不展示“参与”列，避免误导 */
const hasSelectionInfo = computed(() =>
  Boolean(props.result.grants?.some(grant => grant.selected !== undefined))
);

/** 生效授权诊断只读列（选中列随后端能力出现） */
const grantColumns = computed<ReadonlyColumn[]>(() => {
  const columns: ReadonlyColumn[] = [
    {
      label: t("permissionPreview.diagnosisSource"),
      width: 110,
      slot: "source"
    },
    {
      label: t("permissionPreview.diagnosisName"),
      minWidth: 160,
      slot: "name"
    },
    {
      label: t("permissionPreview.diagnosisKind"),
      width: 130,
      slot: "kind"
    }
  ];
  if (hasSelectionInfo.value) {
    columns.push({
      label: t("permissionPreview.diagnosisSelected"),
      width: 90,
      slot: "selected"
    });
  }
  return columns;
});
</script>

<template>
  <div>
    <div class="mt-3 flex flex-wrap items-center gap-2">
      <span class="text-sm text-(--el-text-color-regular)">{{
        t("permissionPreview.hitCount")
      }}</span>
      <span
        data-testid="trial-hit-count"
        class="font-semibold tabular-nums text-(--display-size-sm)"
        >{{ props.result.count }}</span
      >
      <el-tag v-if="props.result.scope_mode" size="small" type="info">
        {{ scopeModeTexts[props.result.scope_mode] }}
      </el-tag>
      <el-tag
        v-if="props.showDraft"
        :type="props.result.draft_applied ? 'success' : 'info'"
        size="small"
      >
        {{
          props.result.draft_applied
            ? t("permissionPreview.draftApplied")
            : t("permissionPreview.draftSkipped")
        }}
      </el-tag>
      <el-tag
        v-if="props.result.elapsed_ms !== undefined"
        size="small"
        type="info"
      >
        {{ t("permissionPreview.elapsed", { ms: props.result.elapsed_ms }) }}
      </el-tag>
      <el-tag v-if="props.stale" size="small" type="warning">
        {{ t("permissionPreview.staleHint") }}
      </el-tag>
    </div>
    <el-alert
      v-if="props.result.note"
      :title="props.result.note"
      class="mt-2"
      :closable="false"
      show-icon
      type="warning"
    />
    <div v-if="props.result.sample?.length" class="mt-2">
      <span class="text-sm text-(--el-text-color-regular)">{{
        t("permissionPreview.sampleRows")
      }}</span>
      <el-tag
        v-for="row in props.result.sample"
        :key="row.pk"
        class="mr-1"
        size="small"
      >
        {{ row.label || row.pk }}
      </el-tag>
      <el-text class="mt-1 block" size="small" type="info">
        {{
          t("permissionPreview.sampleNote", {
            limit: props.result.sample_limit ?? props.result.sample.length
          })
        }}
      </el-text>
    </div>
    <el-collapse v-if="props.result.grants?.length" class="mt-2">
      <el-collapse-item
        :title="`${t('permissionPreview.grantDiagnosis')}（${props.result.grants.length}）`"
        name="grants"
      >
        <ReReadonlyTable
          :columns="grantColumns"
          :rows="props.result.grants ?? []"
          border
          size="small"
        >
          <template #source="{ row }">
            <el-tag
              :type="row.source === 'draft' ? 'warning' : 'info'"
              size="small"
            >
              {{ sourceTexts[row.source] ?? row.source }}
            </el-tag>
          </template>
          <template #name="{ row }">
            <span>{{ row.name }}</span>
            <span v-if="row.dept_name" class="text-(--el-text-color-secondary)">
              （{{ row.dept_name }}）
            </span>
          </template>
          <template #kind="{ row }">
            <el-tag :type="kindTagType(row.kind)" size="small">
              {{ kindTexts[row.kind] ?? row.kind }}
            </el-tag>
          </template>
          <template #selected="{ row }">
            <el-tag :type="row.selected ? 'success' : 'info'" size="small">
              {{
                row.selected
                  ? t("permissionPreview.yes")
                  : t("permissionPreview.no")
              }}
            </el-tag>
          </template>
        </ReReadonlyTable>
      </el-collapse-item>
    </el-collapse>
    <el-input
      :model-value="props.result.sql"
      class="mt-2"
      :rows="5"
      readonly
      type="textarea"
    />
  </div>
</template>
