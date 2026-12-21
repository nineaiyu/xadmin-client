<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import type { MarketCatalogItem } from "@/api/system/pluginMarket";

/** 官方内置包只读表：只展示目录投影，启停引导至模块管理 */
defineOptions({ name: "MarketBuiltinTable" });

withDefaults(
  defineProps<{
    items: MarketCatalogItem[];
    loading?: boolean;
    error?: string;
  }>(),
  { loading: false, error: "" }
);

const emit = defineEmits<{
  navigate: [];
}>();

const { t } = useI18n();

function moduleStateLabel(enabled: unknown): string {
  if (enabled === true) return t("pluginMarket.builtinStateEnabled");
  if (enabled === false) return t("pluginMarket.builtinStateDisabled");
  return t("pluginMarket.builtinStateUnknown");
}

function moduleStateTagType(enabled: unknown): "success" | "info" {
  return enabled === true ? "success" : "info";
}
</script>

<template>
  <div class="flex flex-col gap-2" data-testid="market-builtin">
    <div>
      <div class="font-medium">{{ t("pluginMarket.builtinTitle") }}</div>
      <p class="text-xs text-fg-muted">
        {{ t("pluginMarket.builtinDesc") }}
      </p>
    </div>
    <el-alert
      v-if="error"
      type="error"
      :closable="false"
      show-icon
      :title="t('pluginMarket.builtinLoadFailed')"
      :description="error"
      data-testid="market-builtin-error"
    />
    <div
      v-else-if="loading && !items.length"
      class="text-sm text-fg-muted"
      data-testid="market-builtin-loading"
    >
      {{ t("pluginMarket.builtinLoading") }}
    </div>
    <div
      v-else-if="!items.length"
      class="text-sm text-fg-muted"
      data-testid="market-builtin-empty"
    >
      {{ t("pluginMarket.builtinEmpty") }}
    </div>
    <DataTable
      v-else
      :data="items"
      :label="t('pluginMarket.builtinTitle')"
      size="small"
      max-height="320"
      data-testid="market-builtin-table"
    >
      <el-table-column
        prop="name"
        :label="t('pluginMarket.builtinColName')"
        min-width="160"
      />
      <el-table-column
        prop="id"
        :label="t('pluginMarket.builtinColId')"
        min-width="140"
      />
      <el-table-column :label="t('pluginMarket.builtinColVersion')" width="100">
        <template #default="{ row }">
          {{ row.installed_version || row.latest_version || "-" }}
        </template>
      </el-table-column>
      <el-table-column :label="t('pluginMarket.builtinColState')" width="110">
        <template #default="{ row }">
          <el-tag size="small" :type="moduleStateTagType(row.enabled)">
            {{ moduleStateLabel(row.enabled) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('pluginMarket.builtinColActions')"
        width="150"
        fixed="right"
      >
        <template #default>
          <el-button
            size="small"
            link
            type="primary"
            data-testid="market-builtin-go-module"
            @click="emit('navigate')"
          >
            {{ t("pluginMarket.builtinGoModule") }}
          </el-button>
        </template>
      </el-table-column>
    </DataTable>
  </div>
</template>
