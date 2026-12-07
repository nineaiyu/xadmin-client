<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ImportHeadersResult, ImportTemplateItem } from "@/api/types";
import type { ImportMappingRow } from "../utils/importDataTypes";

defineOptions({ name: "ImportMappingPanel" });

/**
 * 列映射面板（自 ImportData.vue 抽出，行数门禁）：映射模板的选择 / 另存、
 * 「保留未映射列」开关与逐列映射表。状态由导入弹窗持有，本组件只做展示与上抛。
 */
const props = defineProps<{
  parsing: boolean;
  /** 逐列映射行：表头 / 等名候选 / 当前目标字段 */
  mappingRows: ImportMappingRow[];
  /** 目标字段候选 */
  fieldOptions: ImportHeadersResult["data"]["fields"];
  /** 映射模板权限位（无对应权限位时不渲染对应 UI） */
  templateAuth: { list: boolean; create: boolean };
  /** 当前模型的映射模板（下拉选项的数据源） */
  templates: ImportTemplateItem[];
}>();

const selectedTemplate = defineModel<string>("selectedTemplate", {
  required: true
});
const newTemplateName = defineModel<string>("newTemplateName", {
  required: true
});
const keepUnknown = defineModel<boolean>("keepUnknown", { required: true });

const emit = defineEmits<{
  /** 选择或清空映射模板 */
  selectTemplate: [pk: string];
  saveTemplate: [];
  /** 手改某一列的目标字段 */
  updateMapping: [header: string, value: string];
}>();

const { t } = useI18n();

/** 下拉选项：共享模板在名称后标注来源 */
const templateOptions = computed(() =>
  props.templates.map(item => ({
    value: item.pk,
    label: item.is_shared
      ? `${item.name}（${t("exportImport.templateShared")}）`
      : item.name
  }))
);
</script>

<template>
  <el-col v-loading="parsing" :span="24">
    <div class="ml-35 mr-5">
      <div class="mb-1 text-sm text-(--el-text-color-regular)">
        {{ t("exportImport.mappingTip") }}
      </div>
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <el-select
          v-if="templateAuth.list"
          v-model="selectedTemplate"
          class="w-50!"
          clearable
          filterable
          :placeholder="t('exportImport.templatePlaceholder')"
          @change="emit('selectTemplate', $event)"
        >
          <el-option
            v-for="item in templateOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        <template v-if="templateAuth.create">
          <el-input
            v-model="newTemplateName"
            class="w-40!"
            maxlength="64"
            :placeholder="t('exportImport.templateSavePlaceholder')"
          />
          <el-button plain type="primary" @click="emit('saveTemplate')">
            {{ t("exportImport.saveAsTemplate") }}
          </el-button>
        </template>
        <el-tooltip
          :content="t('exportImport.ignoreUnknownTip')"
          placement="top"
        >
          <el-checkbox v-model="keepUnknown">
            {{ t("exportImport.ignoreUnknown") }}
          </el-checkbox>
        </el-tooltip>
      </div>
      <el-table :data="mappingRows" border max-height="240" size="small">
        <el-table-column
          :label="t('exportImport.mappingSource')"
          prop="header"
          show-overflow-tooltip
          width="180"
        />
        <el-table-column :label="t('exportImport.mappingTarget')">
          <template #default="{ row }">
            <el-select
              :model-value="row.field"
              class="w-full!"
              clearable
              filterable
              :placeholder="t('exportImport.mappingIgnore')"
              @update:model-value="
                value => emit('updateMapping', row.header, value)
              "
            >
              <el-option :label="t('exportImport.mappingIgnore')" value="" />
              <el-option
                v-for="item in fieldOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </template>
        </el-table-column>
        <el-table-column width="200">
          <template #default="{ row }">
            <el-tag v-if="row.candidate" size="small" type="success">
              {{ t("exportImport.mappingMatched", { field: row.candidate }) }}
            </el-tag>
            <el-tag v-else size="small" type="info">
              {{ t("exportImport.mappingUnmatched") }}
            </el-tag>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </el-col>
</template>
