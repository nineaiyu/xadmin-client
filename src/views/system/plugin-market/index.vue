<script lang="ts" setup>
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import RePage from "@/components/RePage";
import { hasAuth } from "@/router/utils";
import { resolveInitialPane, syncTabQuery } from "@/utils/tabQuery";
import MarketCatalog from "./components/MarketCatalog.vue";
import MarketSourcesPanel from "./components/MarketSourcesPanel.vue";
import MarketReviewsPanel from "./components/MarketReviewsPanel.vue";

/** 插件市场页：市场 / 插件源 / 评价审核三页签，按权限点显隐 */
defineOptions({ name: "PluginMarket" });

const { t } = useI18n();
const route = useRoute();
const router = useRouter();

// 权限点显式消费：无查看权限的页签不渲染入口
const canCatalog = hasAuth("catalog:PluginMarket");
const canSources = hasAuth("list:PluginMarketSource");
const canReviews = hasAuth("list:PluginMarketReview");
const canPluginManager = hasAuth("list:SystemPlugin");
const tabs = computed(() => [
  { key: "market", auth: canCatalog },
  { key: "sources", auth: canSources },
  { key: "reviews", auth: canReviews }
]);
const hasAnyTab = computed(() => tabs.value.some(tab => tab.auth));
const activeTab = ref(
  resolveInitialPane(tabs.value, route.query.tab, "market")
);
watch(activeTab, key => syncTabQuery(key));

function goSources() {
  if (canSources) activeTab.value = "sources";
}

function goPluginManager() {
  void router.push("/system/plugin/index");
}
</script>

<template>
  <RePage
    data-testid="plugin-market-page"
    :title="t('pluginMarket.title')"
    :description="t('pluginMarket.description')"
  >
    <template #extra>
      <el-button
        v-if="canPluginManager"
        size="small"
        data-testid="plugin-market-go-manager"
        @click="goPluginManager"
      >
        {{ t("pluginMarket.openPluginManager") }}
      </el-button>
    </template>
    <el-alert
      v-if="!hasAnyTab"
      type="warning"
      :closable="false"
      show-icon
      :title="t('pluginMarket.noPermission')"
      :description="t('pluginMarket.noPermissionDesc')"
      data-testid="plugin-market-denied"
    />
    <el-tabs v-else v-model="activeTab" data-testid="plugin-market-tabs">
      <el-tab-pane
        v-if="canCatalog"
        :label="t('pluginMarket.tabMarket')"
        name="market"
      >
        <MarketCatalog @go-sources="goSources" />
      </el-tab-pane>
      <el-tab-pane
        v-if="canSources"
        :label="t('pluginMarket.tabSources')"
        name="sources"
        lazy
      >
        <MarketSourcesPanel />
      </el-tab-pane>
      <el-tab-pane
        v-if="canReviews"
        :label="t('pluginMarket.tabReviews')"
        name="reviews"
        lazy
      >
        <MarketReviewsPanel />
      </el-tab-pane>
    </el-tabs>
  </RePage>
</template>
