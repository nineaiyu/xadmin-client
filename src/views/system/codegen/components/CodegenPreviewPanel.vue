<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import { useI18n } from "vue-i18n";
import ArtifactPreview from "./ArtifactPreview.vue";
import type { CodegenArtifact, CodegenModelItem } from "@/api/system/codegen";

/**
 * 产物预览列（只读）：模型归属提示、预览失败条与重试、产物清单 / 空态。
 *
 * 根节点保持多根（与父列 `flex flex-col` 组合）：预览区用 flex 吃满列内剩余
 * 空间，若再包一层块级容器，高度会退化为 min-height。
 */
defineOptions({ name: "CodegenPreviewPanel" });

defineProps<{
  mode: "single" | "batch";
  /** 当前选中模型（无则不出模型归属提示） */
  selected: CodegenModelItem | null;
  artifacts: CodegenArtifact[];
  previewLoading?: boolean;
  previewError?: string;
}>();

const emit = defineEmits<{ retry: [] }>();

const { t } = useI18n();
</script>

<template>
  <el-alert
    v-if="mode === 'single' && selected"
    :title="`${selected.label} → ${t('codegen.artifactTip')}`"
    type="info"
    :closable="false"
    class="mb-2!"
  />
  <template v-if="mode === 'single'">
    <div v-if="previewError" class="mb-2 flex items-start gap-2">
      <el-alert
        class="flex-1"
        type="error"
        :closable="false"
        show-icon
        :title="t('codegen.previewLoadFailed')"
        :description="previewError"
      />
      <el-button link type="primary" @click="emit('retry')">
        {{ t("plus.retry") }}
      </el-button>
    </div>
    <ArtifactPreview
      v-if="artifacts.length"
      :artifacts="artifacts"
      :loading="Boolean(previewLoading)"
    />
    <ReEmpty v-else :description="t('codegen.previewEmptyTip')" />
  </template>
  <ReEmpty v-else :description="t('codegen.batchPreviewEmpty')" />
</template>
