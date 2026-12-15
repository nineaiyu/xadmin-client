<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import { MagicStick, Download } from "@element-plus/icons-vue";
import { hasAuth } from "@/router/utils";

/**
 * 生成动作条：预览 / 下载 / 实时预览开关与下载失败错误态。
 * 单模型与批量共用（批量只保留下载入口，下载为打包 zip）。
 */
defineOptions({ name: "CodegenActionBar" });

withDefaults(
  defineProps<{
    mode: "single" | "batch";
    previewLoading?: boolean;
    downloadLoading?: boolean;
    canPreview?: boolean;
    canDownload?: boolean;
    downloadError?: string;
  }>(),
  {
    previewLoading: false,
    downloadLoading: false,
    canPreview: false,
    canDownload: false,
    downloadError: ""
  }
);

const emit = defineEmits<{ preview: []; download: [] }>();

const autoPreview = defineModel<boolean>("autoPreview", { default: true });

const { t } = useI18n();
</script>

<template>
  <el-form-item class="mt-3!">
    <template v-if="mode === 'single'">
      <el-button
        v-if="hasAuth('preview:SystemCodeGen')"
        type="primary"
        :icon="MagicStick"
        :loading="previewLoading"
        :disabled="!canPreview"
        @click="emit('preview')"
      >
        {{ t("codegen.preview") }}
      </el-button>
      <el-button
        v-if="hasAuth('download:SystemCodeGen')"
        :icon="Download"
        :loading="downloadLoading"
        :disabled="!canDownload"
        @click="emit('download')"
      >
        {{ t("codegen.download") }}
      </el-button>
      <el-checkbox v-model="autoPreview" class="ml-2!">
        {{ t("codegen.autoPreview") }}
      </el-checkbox>
    </template>
    <el-button
      v-else-if="hasAuth('download:SystemCodeGen')"
      type="primary"
      :icon="Download"
      :loading="downloadLoading"
      :disabled="!canDownload"
      @click="emit('download')"
    >
      {{ t("codegen.batchDownload") }}
    </el-button>
  </el-form-item>
  <div v-if="downloadError" class="mt-2">
    <el-alert
      type="error"
      :closable="false"
      show-icon
      :title="t('codegen.downloadFailed')"
      :description="downloadError"
    />
  </div>
</template>
