<script lang="ts" setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import RePage from "@/components/RePage";
import { hasAuth } from "@/router/utils";
import PluginRuntimePanel from "./components/PluginRuntimePanel.vue";
import ExtensionAdminPanel from "./components/ExtensionAdminPanel.vue";

defineOptions({ name: "SystemPlugin" });

const { t } = useI18n();
const router = useRouter();
const pluginRuntimeRef = ref<InstanceType<typeof PluginRuntimePanel>>();
const extensionAdminRef = ref<InstanceType<typeof ExtensionAdminPanel>>();

// 权限点显式消费：无 list 权限时不渲染打开入口，只展示说明与无权限提示
const canListPlugins = hasAuth("list:SystemPlugin");
const canListExtensions = hasAuth("list:ExtensionAdmin");
const canMarket = hasAuth("catalog:PluginMarket");

function goMarket() {
  void router.push("/system/plugin-market/index");
}
</script>

<template>
  <RePage
    data-testid="system-plugin-page"
    :title="t('menus.pluginManager')"
    :description="t('codegen.pluginPageDescription')"
  >
    <div class="flex flex-col gap-4">
      <el-card shadow="never" data-testid="plugin-runtime-card">
        <template #header>
          <div class="flex-bc gap-2 flex-wrap">
            <span class="font-medium">{{ t("codegen.pluginTitle") }}</span>
            <el-button
              v-if="canListPlugins"
              type="primary"
              size="small"
              data-testid="plugin-runtime-open"
              @click="pluginRuntimeRef?.open()"
            >
              {{ t("codegen.pluginOpen") }}
            </el-button>
          </div>
        </template>
        <p class="text-sm text-(--el-text-color-secondary)">
          {{ t("codegen.pluginCardDesc") }}
        </p>
        <el-alert
          v-if="!canListPlugins"
          class="mt-3!"
          type="warning"
          :closable="false"
          show-icon
          :title="t('codegen.pluginListDenied')"
          data-testid="plugin-list-denied"
        />
      </el-card>
      <el-card v-if="canMarket" shadow="never" data-testid="plugin-market-card">
        <template #header>
          <div class="flex-bc gap-2 flex-wrap">
            <span class="font-medium">
              {{ t("codegen.pluginMarketCardTitle") }}
            </span>
            <el-button
              type="primary"
              size="small"
              data-testid="plugin-market-open"
              @click="goMarket"
            >
              {{ t("codegen.pluginMarketOpen") }}
            </el-button>
          </div>
        </template>
        <p class="text-sm text-(--el-text-color-secondary)">
          {{ t("codegen.pluginMarketCardDesc") }}
        </p>
      </el-card>
      <el-card shadow="never" data-testid="extension-admin-card">
        <template #header>
          <div class="flex-bc gap-2 flex-wrap">
            <span class="font-medium">{{ t("codegen.extensionTitle") }}</span>
            <el-button
              v-if="canListExtensions"
              type="primary"
              size="small"
              data-testid="extension-admin-open"
              @click="extensionAdminRef?.open()"
            >
              {{ t("codegen.extensionOpen") }}
            </el-button>
          </div>
        </template>
        <p class="text-sm text-(--el-text-color-secondary)">
          {{ t("codegen.extensionCardDesc") }}
        </p>
        <el-alert
          v-if="!canListExtensions"
          class="mt-3!"
          type="warning"
          :closable="false"
          show-icon
          :title="t('codegen.extensionListDenied')"
          data-testid="extension-list-denied"
        />
      </el-card>
    </div>
    <PluginRuntimePanel ref="pluginRuntimeRef" />
    <ExtensionAdminPanel ref="extensionAdminRef" />
  </RePage>
</template>
