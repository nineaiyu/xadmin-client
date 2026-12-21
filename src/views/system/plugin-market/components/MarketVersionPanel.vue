<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { MarketPluginVersion } from "@/api/system/pluginMarket";
import type { PermissionDiff } from "../utils/market";
import { formatBytes, formatDateTime, shortDigest } from "../utils/market";

/** 详情内的版本选择、版本元数据与权限授权对比 */
defineOptions({ name: "MarketVersionPanel" });

defineProps<{
  versions: MarketPluginVersion[];
  selected: MarketPluginVersion | null;
  permissionState: PermissionDiff;
}>();

const selectedVersion = defineModel<string>({ default: "" });
const { t } = useI18n();

function versionOptionLabel(version: MarketPluginVersion): string {
  if (!version.compatible) {
    return `${version.version} (${t("pluginMarket.versionIncompatible")})`;
  }
  if (version.deprecated) {
    return `${version.version} (${t("pluginMarket.versionDeprecated")})`;
  }
  return version.version;
}
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="market-version-panel">
    <div class="flex flex-col gap-2">
      <span class="font-medium">{{ t("pluginMarket.versionSection") }}</span>
      <el-select
        v-model="selectedVersion"
        :placeholder="t('pluginMarket.versionLabel')"
        class="w-64"
        data-testid="market-detail-version-select"
      >
        <el-option
          v-for="version in versions"
          :key="version.version"
          :value="version.version"
          :label="versionOptionLabel(version)"
          :disabled="!version.compatible"
        />
      </el-select>
      <div
        v-if="selected"
        class="flex flex-col gap-2 rounded-md border border-(--el-border-color-lighter) p-3"
        data-testid="market-detail-version"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium">{{ selected.version }}</span>
          <el-tag
            size="small"
            :type="selected.compatible ? 'success' : 'danger'"
          >
            {{
              selected.compatible
                ? t("pluginMarket.versionCompatible")
                : t("pluginMarket.versionIncompatible")
            }}
          </el-tag>
          <el-tag v-if="selected.deprecated" size="small" type="warning">
            {{ t("pluginMarket.versionDeprecated") }}
          </el-tag>
        </div>
        <div
          class="grid grid-cols-1 gap-1 text-xs text-fg-muted sm:grid-cols-2"
        >
          <span>
            {{ t("pluginMarket.versionHost") }}: {{ selected.host || "-" }}
          </span>
          <span>
            {{ t("pluginMarket.versionSdkBackend") }}:
            {{ selected.sdk?.backend || "-" }}
          </span>
          <span>
            {{ t("pluginMarket.versionSdkFrontend") }}:
            {{ selected.sdk?.frontend || "-" }}
          </span>
          <span>
            {{ t("pluginMarket.versionPublishedAt") }}:
            {{ formatDateTime(selected.published_at) || "-" }}
          </span>
          <span>
            {{ t("pluginMarket.versionSize") }}:
            {{ formatBytes(selected.size) }}
          </span>
          <span class="break-all">
            {{ t("pluginMarket.versionSha256") }}:
            <span :title="selected.sha256">
              {{ shortDigest(selected.sha256) }}
            </span>
          </span>
        </div>
        <div
          v-if="selected.changelog"
          class="text-sm whitespace-pre-wrap wrap-break-word"
        >
          <div class="text-xs text-fg-muted">
            {{ t("pluginMarket.versionChangelog") }}
          </div>
          {{ selected.changelog }}
        </div>
      </div>
    </div>

    <div class="flex flex-col gap-2" data-testid="market-detail-permissions">
      <span class="font-medium">
        {{ t("pluginMarket.versionPermissions") }}
      </span>
      <div v-if="!permissionState.all.length" class="text-sm text-fg-muted">
        {{ t("pluginMarket.noPermissions") }}
      </div>
      <div v-else class="flex flex-col gap-1">
        <div
          v-for="permission in permissionState.all"
          :key="permission"
          class="flex items-center gap-2 text-sm"
        >
          <span class="break-all">{{ permission }}</span>
          <el-tag
            size="small"
            :type="
              permissionState.granted.includes(permission)
                ? 'success'
                : 'warning'
            "
          >
            {{
              permissionState.granted.includes(permission)
                ? t("pluginMarket.permissionGranted")
                : t("pluginMarket.permissionPending")
            }}
          </el-tag>
        </div>
      </div>
    </div>
  </div>
</template>
