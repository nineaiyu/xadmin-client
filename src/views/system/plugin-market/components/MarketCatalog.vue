<script lang="ts" setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { hasAuth } from "@/router/utils";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketCatalogData,
  MarketCatalogItem,
  MarketCatalogQuery,
  PluginMarketOrigin,
  PluginMarketSort
} from "@/api/system/pluginMarket";
import MarketBuiltinTable from "./MarketBuiltinTable.vue";
import MarketDetailDrawer from "./MarketDetailDrawer.vue";
import MarketPluginCard from "./MarketPluginCard.vue";
import {
  collectCategories,
  invokeMarket,
  type MarketFailure
} from "../utils/market";

/** 市场页签：筛选 / 排序 / 分页的目录卡片列表 + 官方内置包只读表 + 详情抽屉 */
defineOptions({ name: "MarketCatalog" });

const emit = defineEmits<{
  "go-sources": [];
}>();

const { t } = useI18n();
const router = useRouter();

// 权限点显式消费：无目录权限时不加载数据，只展示无权限说明
const canView = hasAuth("catalog:PluginMarket");
const canGoSources = hasAuth("list:PluginMarketSource");

const filters = reactive({
  q: "",
  sourceId: "",
  category: "",
  origin: "all" as PluginMarketOrigin | "all",
  installed: "" as "" | "true" | "false",
  updatable: false,
  sort: "relevance" as PluginMarketSort,
  page: 1,
  pageSize: 20
});
const searchText = ref("");
const catalog = ref<MarketCatalogData | null>(null);
const loading = ref(false);
const failure = ref<MarketFailure | null>(null);
const builtinItems = ref<MarketCatalogItem[]>([]);
const builtinLoading = ref(false);
const builtinError = ref("");
const detailVisible = ref(false);
const detailPackageId = ref("");
const detailSourceId = ref<number | null>(null);
let disposed = false;

const items = computed(() => catalog.value?.items ?? []);
const total = computed(() => catalog.value?.total ?? 0);
const sourceOptions = computed(() => catalog.value?.sources ?? []);
const sourceErrors = computed(() =>
  sourceOptions.value.filter(source => Boolean(source.last_error))
);
const categoryOptions = computed(() => {
  const list = collectCategories(items.value);
  if (filters.category && !list.includes(filters.category)) {
    list.push(filters.category);
    list.sort((a, b) => a.localeCompare(b));
  }
  return list;
});
const hasFilters = computed(
  () =>
    Boolean(filters.q.trim()) ||
    Boolean(filters.sourceId) ||
    Boolean(filters.category) ||
    filters.origin !== "all" ||
    Boolean(filters.installed) ||
    filters.updatable
);

function buildQuery(): MarketCatalogQuery {
  const query: MarketCatalogQuery = {
    sort: filters.sort,
    page: filters.page,
    page_size: filters.pageSize
  };
  const keyword = filters.q.trim();
  if (keyword) query.q = keyword;
  if (filters.sourceId) query.source_id = Number(filters.sourceId);
  if (filters.category) query.category = filters.category;
  if (filters.origin !== "all") query.origin = filters.origin;
  if (filters.installed) query.installed = filters.installed === "true";
  if (filters.updatable) query.updatable = true;
  return query;
}

async function loadCatalog() {
  loading.value = true;
  failure.value = null;
  const outcome = await invokeMarket(
    () => pluginMarketApi.catalog(buildQuery()),
    t("pluginMarket.loadFailed")
  );
  if (disposed) return;
  loading.value = false;
  if (!outcome.ok) {
    failure.value = { detail: outcome.detail, problems: outcome.problems };
    return;
  }
  catalog.value = outcome.data;
}

async function loadBuiltin() {
  builtinLoading.value = true;
  builtinError.value = "";
  const outcome = await invokeMarket(
    () =>
      pluginMarketApi.catalog({ origin: "builtin", page: 1, page_size: 100 }),
    t("pluginMarket.builtinLoadFailed")
  );
  if (disposed) return;
  builtinLoading.value = false;
  if (!outcome.ok) {
    builtinError.value = outcome.detail;
    return;
  }
  builtinItems.value = outcome.data.items ?? [];
}

async function refreshAll() {
  await Promise.all([loadCatalog(), loadBuiltin()]);
}

function onRefresh() {
  failure.value = null;
  void refreshAll();
}

function onSearch() {
  filters.q = searchText.value;
  filters.page = 1;
  void loadCatalog();
}

function onFilterChange() {
  filters.page = 1;
  void loadCatalog();
}

function onPageChange(page: number) {
  filters.page = page;
  void loadCatalog();
}

function openDetail(item: MarketCatalogItem) {
  detailPackageId.value = item.id;
  detailSourceId.value = item.source_id;
  detailVisible.value = true;
}

function onUpdated() {
  void refreshAll();
}

function goModule() {
  void router.push("/system/module/index");
}

onMounted(() => {
  if (canView) void refreshAll();
});

onBeforeUnmount(() => {
  disposed = true;
  loading.value = false;
  builtinLoading.value = false;
});
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="market-catalog">
    <el-alert
      v-if="!canView"
      type="warning"
      :closable="false"
      show-icon
      :title="t('pluginMarket.noPermission')"
      :description="t('pluginMarket.noPermissionDesc')"
      data-testid="market-catalog-denied"
    />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <el-input
          v-model="searchText"
          :placeholder="t('pluginMarket.searchPlaceholder')"
          clearable
          class="w-64"
          data-testid="market-search-input"
          @keyup.enter="onSearch"
        />
        <el-button
          type="primary"
          :loading="loading"
          data-testid="market-search-btn"
          @click="onSearch"
        >
          {{ t("pluginMarket.search") }}
        </el-button>
        <el-select
          v-model="filters.sourceId"
          :placeholder="t('pluginMarket.allSources')"
          clearable
          class="w-44"
          data-testid="market-source-filter"
          @change="onFilterChange"
        >
          <el-option
            v-for="source in sourceOptions"
            :key="source.id"
            :label="source.name"
            :value="String(source.id)"
          />
        </el-select>
        <el-select
          v-model="filters.category"
          :placeholder="t('pluginMarket.allCategories')"
          clearable
          class="w-40"
          data-testid="market-category-filter"
          @change="onFilterChange"
        >
          <el-option
            v-for="category in categoryOptions"
            :key="category"
            :label="category"
            :value="category"
          />
        </el-select>
        <el-select
          v-model="filters.origin"
          class="w-40"
          data-testid="market-origin-filter"
          @change="onFilterChange"
        >
          <el-option :label="t('pluginMarket.originAll')" value="all" />
          <el-option :label="t('pluginMarket.originRuntime')" value="runtime" />
          <el-option :label="t('pluginMarket.originBuiltin')" value="builtin" />
        </el-select>
        <el-select
          v-model="filters.installed"
          class="w-36"
          data-testid="market-installed-filter"
          @change="onFilterChange"
        >
          <el-option :label="t('pluginMarket.installedAll')" value="" />
          <el-option :label="t('pluginMarket.installedTrue')" value="true" />
          <el-option :label="t('pluginMarket.installedFalse')" value="false" />
        </el-select>
        <el-checkbox
          v-model="filters.updatable"
          data-testid="market-updatable-filter"
          @change="onFilterChange"
        >
          {{ t("pluginMarket.updatableOnly") }}
        </el-checkbox>
        <el-select
          v-model="filters.sort"
          class="w-40"
          data-testid="market-sort-select"
          @change="onFilterChange"
        >
          <el-option
            :label="t('pluginMarket.sortRelevance')"
            value="relevance"
          />
          <el-option :label="t('pluginMarket.sortName')" value="name" />
          <el-option :label="t('pluginMarket.sortUpdated')" value="updated" />
          <el-option :label="t('pluginMarket.sortRating')" value="rating" />
        </el-select>
        <el-button
          :loading="loading"
          data-testid="market-refresh"
          @click="onRefresh"
        >
          {{ t("pluginMarket.refreshCatalog") }}
        </el-button>
        <el-tag
          v-if="catalog?.refreshing"
          size="small"
          type="warning"
          data-testid="market-refreshing"
        >
          {{ t("pluginMarket.refreshing") }}
        </el-tag>
      </div>

      <div
        v-if="sourceErrors.length"
        class="flex flex-col gap-1"
        data-testid="market-source-errors"
      >
        <el-alert
          v-for="source in sourceErrors"
          :key="source.id"
          type="warning"
          :closable="false"
          :title="`${source.name}: ${t('pluginMarket.sourceError')}`"
          :description="source.last_error"
        />
      </div>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="t('pluginMarket.loadFailed')"
        data-testid="market-failure"
      >
        <div class="text-xs/5 break-all">{{ failure.detail }}</div>
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
        <el-button link type="primary" size="small" @click="onRefresh">
          {{ t("pluginMarket.retry") }}
        </el-button>
      </el-alert>

      <div
        v-if="loading && !catalog"
        class="text-sm text-fg-muted"
        data-testid="market-loading"
      >
        {{ t("pluginMarket.loading") }}
      </div>
      <div
        v-else-if="!failure && !items.length"
        class="flex flex-col items-center gap-2 py-6"
        data-testid="market-empty"
      >
        <el-empty
          :description="
            hasFilters
              ? t('pluginMarket.emptyFiltered')
              : t('pluginMarket.emptyTitle')
          "
        />
        <p class="text-sm text-fg-muted">{{ t("pluginMarket.emptyDesc") }}</p>
        <div class="flex items-center gap-2">
          <el-button size="small" :loading="loading" @click="onRefresh">
            {{ t("pluginMarket.refreshCatalog") }}
          </el-button>
          <el-button
            v-if="canGoSources"
            size="small"
            type="primary"
            plain
            data-testid="market-empty-go-sources"
            @click="emit('go-sources')"
          >
            {{ t("pluginMarket.goSources") }}
          </el-button>
        </div>
      </div>
      <template v-else-if="items.length">
        <div
          class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3"
          data-testid="market-grid"
        >
          <MarketPluginCard
            v-for="item in items"
            :key="`${item.source_id ?? 'builtin'}-${item.id}`"
            :item="item"
            @view="openDetail"
          />
        </div>
        <div class="flex-bc gap-2">
          <span class="text-xs text-fg-muted" data-testid="market-total">
            {{ t("pluginMarket.totalSummary", { total }) }}
          </span>
          <el-pagination
            v-if="total > filters.pageSize"
            background
            layout="prev, pager, next"
            :total="total"
            :page-size="filters.pageSize"
            :current-page="filters.page"
            data-testid="market-pagination"
            @current-change="onPageChange"
          />
        </div>
      </template>

      <el-divider />

      <MarketBuiltinTable
        :items="builtinItems"
        :loading="builtinLoading"
        :error="builtinError"
        @navigate="goModule"
      />

      <MarketDetailDrawer
        v-model="detailVisible"
        :package-id="detailPackageId"
        :source-id="detailSourceId"
        @updated="onUpdated"
      />
    </template>
  </div>
</template>
