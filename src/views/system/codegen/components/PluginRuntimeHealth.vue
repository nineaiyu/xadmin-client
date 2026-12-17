<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { RuntimePluginHealthData } from "@/api/system/pluginRuntime";

/** 运行时插件健康摘要（计数 / 轮询状态 / 宿主根路径）。 */
defineOptions({ name: "CodegenPluginRuntimeHealth" });

defineProps<{
  health: RuntimePluginHealthData | null;
  loading?: boolean;
  error?: string;
}>();

const { t } = useI18n();
</script>

<template>
  <div>
    <div class="font-medium mb-1">{{ t("codegen.pluginHealth") }}</div>
    <el-alert
      v-if="error"
      type="error"
      :closable="false"
      show-icon
      :title="t('codegen.pluginHealthLoadFailed')"
      :description="error"
      data-testid="plugin-health-error"
    />
    <el-alert
      v-else-if="loading && !health"
      type="info"
      :closable="false"
      :title="t('codegen.pluginLoading')"
    />
    <div
      v-else-if="health"
      class="flex flex-wrap items-center gap-2"
      data-testid="plugin-health-summary"
    >
      <el-tag size="small" :type="health.ok ? 'success' : 'danger'">
        {{
          health.ok ? t("codegen.pluginHealthOk") : t("codegen.pluginHealthBad")
        }}
      </el-tag>
      <el-tag size="small" type="info">
        {{ t("codegen.pluginHealthTotal") }} {{ health.counts.total }}
      </el-tag>
      <el-tag size="small" type="info">
        {{ t("codegen.pluginHealthAvailable") }} {{ health.counts.available }}
      </el-tag>
      <el-tag size="small" type="info">
        {{ t("codegen.pluginHealthEnabled") }} {{ health.counts.enabled }}
      </el-tag>
      <el-tag size="small" type="info">
        {{ t("codegen.pluginHealthErrors") }} {{ health.counts.errors }}
      </el-tag>
      <el-tag size="small" type="info">
        {{ t("codegen.pluginWatching") }}
        {{
          health.watching
            ? t("codegen.pluginWatchingOn")
            : t("codegen.pluginWatchingOff")
        }}
      </el-tag>
      <span
        class="text-xs break-all text-(--el-text-color-secondary)"
        data-testid="plugin-health-root"
      >
        {{ health.root }}
      </span>
    </div>
  </div>
</template>
