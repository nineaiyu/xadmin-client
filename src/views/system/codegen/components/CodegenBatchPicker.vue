<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { CodegenModelItem } from "@/api/system/codegen";

/** 批量生成：多选模型 + 口径提示（批量模式不做字段配置）。 */
defineOptions({ name: "CodegenBatchPicker" });

defineProps<{
  models: CodegenModelItem[];
  modelsLoading: boolean;
}>();

const batchModels = defineModel<string[]>({ required: true });

const { t } = useI18n();
</script>

<template>
  <div>
    <el-form label-width="90px" label-position="left" class="mb-2">
      <el-form-item :label="t('codegen.model')" required>
        <el-select
          v-model="batchModels"
          multiple
          filterable
          :aria-label="t('codegen.model')"
          collapse-tags
          collapse-tags-tooltip
          :loading="modelsLoading"
          :placeholder="t('codegen.batchModelPlaceholder')"
        >
          <el-option
            v-for="item in models"
            :key="item.label"
            :value="item.label"
            :label="`${item.label}（${item.verbose_name}）`"
          />
        </el-select>
      </el-form-item>
    </el-form>
    <el-alert
      :title="t('codegen.batchTip')"
      type="info"
      :closable="false"
      class="mb-2!"
    />
  </div>
</template>
