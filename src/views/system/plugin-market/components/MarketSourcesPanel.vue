<script lang="ts" setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import { hasAuth } from "@/router/utils";
import { useConfirm } from "@/hooks/useConfirm";
import { message } from "@/utils/message";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type { MarketSourceItem } from "@/api/system/pluginMarket";
import MarketSourceFormDrawer from "./MarketSourceFormDrawer.vue";
import {
  formatDateTime,
  invokeMarket,
  type MarketFailure
} from "../utils/market";

/** 插件源页签：源列表、启用开关、刷新 / 测试 / 编辑 / 删除与官方源只读保护 */
defineOptions({ name: "MarketSourcesPanel" });

const { t } = useI18n();
const confirm = useConfirm();

// 权限点显式消费：无权用户不渲染对应入口（避免点击后才 403）
const canList = hasAuth("list:PluginMarketSource");
const canCreate = hasAuth("create:PluginMarketSource");
const canUpdate = hasAuth("update:PluginMarketSource");
const canRemove = hasAuth("remove:PluginMarketSource");
const canRefresh = hasAuth("refresh:PluginMarketSource");
const canTest = hasAuth("test:PluginMarketSource");

const sources = ref<MarketSourceItem[]>([]);
const loading = ref(false);
const loadFailure = ref<MarketFailure | null>(null);
const actionFailure = ref<MarketFailure | null>(null);
const busyKey = ref("");
const formVisible = ref(false);
const editingSource = ref<MarketSourceItem | null>(null);
let disposed = false;

function sourceTypeLabel(value: unknown): string {
  if (value === "index") return t("pluginMarket.sourceTypeIndex");
  if (value === "github") return t("pluginMarket.sourceTypeGithub");
  return String(value ?? "-");
}

function sourceTarget(source: unknown): string {
  if (!source || typeof source !== "object") return "-";
  const record = source as Partial<MarketSourceItem>;
  if (record.source_type === "github") return record.config?.repo || "-";
  return record.url || "-";
}

function reportFailure(outcome: MarketFailure) {
  actionFailure.value = {
    detail: outcome.detail,
    problems: outcome.problems
  };
  message(outcome.detail, { type: "error" });
}

async function loadSources() {
  if (!canList) return;
  loading.value = true;
  loadFailure.value = null;
  const outcome = await invokeMarket(
    () => pluginMarketApi.sources(),
    t("pluginMarket.sourcesLoadFailed")
  );
  if (disposed) return;
  loading.value = false;
  if (!outcome.ok) {
    loadFailure.value = { detail: outcome.detail, problems: outcome.problems };
    return;
  }
  sources.value = outcome.data.sources ?? [];
}

function openCreate() {
  editingSource.value = null;
  formVisible.value = true;
}

function openEdit(source: MarketSourceItem) {
  editingSource.value = source;
  formVisible.value = true;
}

function onSaved() {
  void loadSources();
}

async function onToggle(source: MarketSourceItem, value: unknown) {
  if (!canUpdate || busyKey.value) return;
  busyKey.value = `toggle:${source.id}`;
  actionFailure.value = null;
  try {
    const outcome = await invokeMarket(
      () =>
        pluginMarketApi.updateSource(source.id, { enabled: Boolean(value) }),
      t("pluginMarket.sourceToggleFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      await loadSources();
      return;
    }
    message(t("pluginMarket.sourceToggleOk"), { type: "success" });
    await loadSources();
  } finally {
    if (!disposed) busyKey.value = "";
  }
}

async function onRefresh(source: MarketSourceItem) {
  if (!canRefresh || busyKey.value) return;
  busyKey.value = `refresh:${source.id}`;
  actionFailure.value = null;
  try {
    const outcome = await invokeMarket(
      () => pluginMarketApi.refreshSource(source.id),
      t("pluginMarket.sourceRefreshFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(
      t("pluginMarket.sourceRefreshOk", {
        count: outcome.data.entries ?? 0
      }),
      { type: "success" }
    );
    await loadSources();
  } finally {
    if (!disposed) busyKey.value = "";
  }
}

async function onTest(source: MarketSourceItem) {
  if (!canTest || busyKey.value) return;
  busyKey.value = `test:${source.id}`;
  actionFailure.value = null;
  try {
    const outcome = await invokeMarket(
      () => pluginMarketApi.testSource(source.id),
      t("pluginMarket.sourceTestFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(
      t("pluginMarket.sourceTestOk", {
        count: outcome.data.entries ?? 0
      }),
      { type: "success" }
    );
  } finally {
    if (!disposed) busyKey.value = "";
  }
}

async function onDelete(source: MarketSourceItem) {
  if (!canRemove || source.is_system || busyKey.value) return;
  const confirmed = await confirm(
    t("pluginMarket.sourceDeleteConfirm", { name: source.name }),
    { danger: true }
  );
  if (!confirmed || disposed) return;
  busyKey.value = `delete:${source.id}`;
  actionFailure.value = null;
  try {
    const outcome = await invokeMarket(
      () => pluginMarketApi.removeSource(source.id),
      t("pluginMarket.sourceDeleteFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(t("pluginMarket.sourceDeleteOk"), { type: "success" });
    await loadSources();
  } finally {
    if (!disposed) busyKey.value = "";
  }
}

onMounted(() => {
  if (canList) void loadSources();
});

onBeforeUnmount(() => {
  disposed = true;
  loading.value = false;
  busyKey.value = "";
});
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="market-sources-panel">
    <div class="flex-bc flex-wrap gap-2">
      <div>
        <div class="font-medium">{{ t("pluginMarket.sourcesTitle") }}</div>
        <p class="text-xs text-fg-muted">
          {{ t("pluginMarket.sourcesDesc") }}
        </p>
      </div>
      <div class="flex items-center gap-2">
        <el-button
          size="small"
          :loading="loading"
          :disabled="!canList"
          data-testid="market-sources-refresh"
          @click="loadSources"
        >
          {{ t("pluginMarket.sourceRefreshAction") }}
        </el-button>
        <el-button
          v-if="canCreate"
          size="small"
          type="primary"
          data-testid="market-sources-create"
          @click="openCreate"
        >
          {{ t("pluginMarket.sourceCreateAction") }}
        </el-button>
      </div>
    </div>

    <el-alert
      v-if="!canList"
      type="warning"
      :closable="false"
      show-icon
      :title="t('pluginMarket.sourceListDenied')"
      data-testid="market-sources-denied"
    />
    <template v-else>
      <el-alert
        v-if="loadFailure"
        type="error"
        :closable="false"
        show-icon
        :title="t('pluginMarket.sourcesLoadFailed')"
        data-testid="market-sources-load-error"
      >
        <div class="text-xs/5 break-all">{{ loadFailure.detail }}</div>
        <div
          v-for="(item, index) in loadFailure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
        <el-button link type="primary" size="small" @click="loadSources">
          {{ t("pluginMarket.retry") }}
        </el-button>
      </el-alert>

      <el-alert
        v-if="actionFailure"
        type="error"
        :closable="false"
        show-icon
        :title="actionFailure.detail"
        data-testid="market-sources-action-error"
      >
        <div
          v-for="(item, index) in actionFailure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>

      <div
        v-if="loading && !sources.length"
        class="text-sm text-fg-muted"
        data-testid="market-sources-loading"
      >
        {{ t("pluginMarket.loading") }}
      </div>
      <div
        v-else-if="!loadFailure && !sources.length"
        class="text-sm text-fg-muted"
        data-testid="market-sources-empty"
      >
        {{ t("pluginMarket.sourcesEmpty") }}
      </div>
      <DataTable
        v-else
        :data="sources"
        :label="t('pluginMarket.sourcesTitle')"
        size="small"
        max-height="420"
        data-testid="market-sources-table"
      >
        <el-table-column
          :label="t('pluginMarket.sourceColName')"
          min-width="150"
        >
          <template #default="{ row }">
            <div class="flex flex-wrap items-center gap-1">
              <span class="break-all">{{ row.name }}</span>
              <el-tag v-if="row.is_system" size="small" type="info">
                {{ t("pluginMarket.sourceSystem") }}
              </el-tag>
            </div>
          </template>
        </el-table-column>
        <el-table-column :label="t('pluginMarket.sourceColType')" width="110">
          <template #default="{ row }">
            <el-tag
              size="small"
              :type="row.source_type === 'github' ? 'warning' : 'primary'"
            >
              {{ sourceTypeLabel(row.source_type) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('pluginMarket.sourceColTarget')"
          min-width="200"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="break-all">{{ sourceTarget(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('pluginMarket.sourceColEnabled')"
          width="80"
          align="center"
        >
          <template #default="{ row }">
            <el-switch
              :model-value="row.enabled"
              :disabled="!canUpdate || Boolean(busyKey)"
              :data-testid="`market-source-toggle-${row.id}`"
              @change="value => onToggle(row as MarketSourceItem, value)"
            />
          </template>
        </el-table-column>
        <el-table-column
          prop="priority"
          :label="t('pluginMarket.sourceColPriority')"
          width="80"
          align="center"
        />
        <el-table-column
          :label="t('pluginMarket.sourceColRefreshed')"
          min-width="150"
        >
          <template #default="{ row }">
            {{
              formatDateTime(row.last_refreshed_at) ||
              t("pluginMarket.sourceNeverRefreshed")
            }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('pluginMarket.sourceColError')"
          min-width="160"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span v-if="row.last_error" class="break-all">
              {{ row.last_error }}
            </span>
            <span v-else>-</span>
          </template>
        </el-table-column>
        <el-table-column
          :label="t('pluginMarket.sourceColActions')"
          width="280"
          fixed="right"
        >
          <template #default="{ row }">
            <div class="flex flex-wrap items-center gap-1">
              <el-button
                v-if="canRefresh"
                size="small"
                plain
                :loading="busyKey === `refresh:${row.id}`"
                :disabled="Boolean(busyKey)"
                :data-testid="`market-source-refresh-${row.id}`"
                @click="onRefresh(row as MarketSourceItem)"
              >
                {{ t("pluginMarket.sourceRefreshAction") }}
              </el-button>
              <el-button
                v-if="canTest"
                size="small"
                plain
                :loading="busyKey === `test:${row.id}`"
                :disabled="Boolean(busyKey)"
                :data-testid="`market-source-test-${row.id}`"
                @click="onTest(row as MarketSourceItem)"
              >
                {{ t("pluginMarket.sourceTestAction") }}
              </el-button>
              <el-button
                v-if="canUpdate && !row.is_system"
                size="small"
                plain
                :disabled="Boolean(busyKey)"
                :data-testid="`market-source-edit-${row.id}`"
                @click="openEdit(row as MarketSourceItem)"
              >
                {{ t("pluginMarket.sourceEditAction") }}
              </el-button>
              <el-button
                v-if="canRemove && !row.is_system"
                size="small"
                type="danger"
                plain
                :loading="busyKey === `delete:${row.id}`"
                :disabled="Boolean(busyKey)"
                :data-testid="`market-source-delete-${row.id}`"
                @click="onDelete(row as MarketSourceItem)"
              >
                {{ t("pluginMarket.sourceDeleteAction") }}
              </el-button>
            </div>
          </template>
        </el-table-column>
      </DataTable>
    </template>

    <MarketSourceFormDrawer
      v-model="formVisible"
      :source="editingSource"
      :can-test="canTest"
      @saved="onSaved"
    />
  </div>
</template>
