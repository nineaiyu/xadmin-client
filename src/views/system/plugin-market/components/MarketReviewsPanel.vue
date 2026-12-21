<script lang="ts" setup>
import { onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import { hasAuth } from "@/router/utils";
import { useConfirm } from "@/hooks/useConfirm";
import { message } from "@/utils/message";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketAdminReview,
  MarketReviewListQuery,
  MarketReviewModerationStatus,
  MarketReviewStatus
} from "@/api/system/pluginMarket";
import {
  formatDateTime,
  invokeMarket,
  type MarketFailure
} from "../utils/market";

/** 评价审核页签：管理端评价列表、状态筛选与隐藏 / 恢复 */
defineOptions({ name: "MarketReviewsPanel" });

const { t } = useI18n();
const confirm = useConfirm();

// 权限点显式消费：无列表权限时不加载并展示说明，无审核权限隐藏操作
const canList = hasAuth("list:PluginMarketReview");
const canModerate = hasAuth("moderate:PluginMarketReview");

const filters = reactive({
  status: "" as "" | MarketReviewStatus,
  packageId: "",
  page: 1,
  pageSize: 20
});
const items = ref<MarketAdminReview[]>([]);
const total = ref(0);
const loading = ref(false);
const failure = ref<MarketFailure | null>(null);
const busyKey = ref("");
let disposed = false;

function buildQuery(): MarketReviewListQuery {
  const query: MarketReviewListQuery = {
    page: filters.page,
    page_size: filters.pageSize
  };
  if (filters.status) query.status = filters.status;
  const packageId = filters.packageId.trim();
  if (packageId) query.package_id = packageId;
  return query;
}

function statusLabel(status: unknown): string {
  if (status === "pending") return t("pluginMarket.reviewsStatusPending");
  if (status === "published") return t("pluginMarket.reviewsStatusPublished");
  if (status === "hidden") return t("pluginMarket.reviewsStatusHidden");
  return String(status ?? "-");
}

function statusTagType(status: unknown): "warning" | "success" | "info" {
  if (status === "pending") return "warning";
  if (status === "published") return "success";
  return "info";
}

function moderateActionLabel(status: unknown): string {
  if (status === "published") return t("pluginMarket.reviewsHideAction");
  if (status === "pending") return t("pluginMarket.reviewsApproveAction");
  return t("pluginMarket.reviewsRestoreAction");
}

function starsOf(value: unknown): string {
  const count = Number(value);
  if (!Number.isFinite(count)) return "";
  return "★".repeat(Math.max(0, Math.min(5, Math.round(count))));
}

async function loadReviews() {
  if (!canList) return;
  loading.value = true;
  failure.value = null;
  const outcome = await invokeMarket(
    () => pluginMarketApi.listReviews(buildQuery()),
    t("pluginMarket.reviewsLoadFailed")
  );
  if (disposed) return;
  loading.value = false;
  if (!outcome.ok) {
    failure.value = { detail: outcome.detail, problems: outcome.problems };
    return;
  }
  items.value = outcome.data.items ?? [];
  total.value = outcome.data.total ?? 0;
}

function onFilterChange() {
  filters.page = 1;
  void loadReviews();
}

function onReset() {
  filters.status = "";
  filters.packageId = "";
  filters.page = 1;
  void loadReviews();
}

function onPageChange(page: number) {
  filters.page = page;
  void loadReviews();
}

async function onModerate(review: MarketAdminReview) {
  if (!canModerate || busyKey.value) return;
  const target: MarketReviewModerationStatus =
    review.status === "published" ? "hidden" : "published";
  const confirmed = await confirm(
    target === "hidden"
      ? t("pluginMarket.reviewsHideConfirm")
      : t("pluginMarket.reviewsRestoreConfirm"),
    { danger: target === "hidden" }
  );
  if (!confirmed || disposed) return;
  busyKey.value = `moderate:${review.id}`;
  failure.value = null;
  try {
    const outcome = await invokeMarket(
      () => pluginMarketApi.moderateReview(review.id, { status: target }),
      t("pluginMarket.reviewsModerateFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      failure.value = { detail: outcome.detail, problems: outcome.problems };
      message(outcome.detail, { type: "error" });
      return;
    }
    message(t("pluginMarket.reviewsModerateOk"), { type: "success" });
    await loadReviews();
  } finally {
    if (!disposed) busyKey.value = "";
  }
}

onMounted(() => {
  if (canList) void loadReviews();
});

onBeforeUnmount(() => {
  disposed = true;
  loading.value = false;
  busyKey.value = "";
});
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="market-reviews-panel">
    <div>
      <div class="font-medium">{{ t("pluginMarket.reviewsAdminTitle") }}</div>
      <p class="text-xs text-fg-muted">
        {{ t("pluginMarket.reviewsAdminDesc") }}
      </p>
    </div>

    <el-alert
      v-if="!canList"
      type="warning"
      :closable="false"
      show-icon
      :title="t('pluginMarket.reviewsListDenied')"
      data-testid="market-reviews-denied"
    />
    <template v-else>
      <div class="flex flex-wrap items-center gap-2">
        <el-input
          v-model="filters.packageId"
          :placeholder="t('pluginMarket.reviewsPackagePlaceholder')"
          clearable
          class="w-56"
          data-testid="market-reviews-package-input"
          @keyup.enter="onFilterChange"
        />
        <el-select
          v-model="filters.status"
          class="w-40"
          data-testid="market-reviews-status-filter"
          @change="onFilterChange"
        >
          <el-option :label="t('pluginMarket.reviewsStatusAll')" value="" />
          <el-option
            :label="t('pluginMarket.reviewsStatusPending')"
            value="pending"
          />
          <el-option
            :label="t('pluginMarket.reviewsStatusPublished')"
            value="published"
          />
          <el-option
            :label="t('pluginMarket.reviewsStatusHidden')"
            value="hidden"
          />
        </el-select>
        <el-button
          type="primary"
          :loading="loading"
          data-testid="market-reviews-search"
          @click="onFilterChange"
        >
          {{ t("pluginMarket.reviewsSearch") }}
        </el-button>
        <el-button data-testid="market-reviews-reset" @click="onReset">
          {{ t("pluginMarket.reviewsReset") }}
        </el-button>
        <span class="text-xs text-fg-muted" data-testid="market-reviews-total">
          {{ t("pluginMarket.reviewsTotalSummary", { total }) }}
        </span>
      </div>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="t('pluginMarket.reviewsLoadFailed')"
        data-testid="market-reviews-failure"
      >
        <div class="text-xs/5 break-all">{{ failure.detail }}</div>
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
        <el-button link type="primary" size="small" @click="loadReviews">
          {{ t("pluginMarket.retry") }}
        </el-button>
      </el-alert>

      <div
        v-if="loading && !items.length"
        class="text-sm text-fg-muted"
        data-testid="market-reviews-loading"
      >
        {{ t("pluginMarket.loading") }}
      </div>
      <div
        v-else-if="!failure && !items.length"
        class="text-sm text-fg-muted"
        data-testid="market-reviews-empty"
      >
        {{ t("pluginMarket.reviewsAdminEmpty") }}
      </div>
      <DataTable
        v-else-if="items.length"
        :data="items"
        :label="t('pluginMarket.reviewsAdminTitle')"
        size="small"
        max-height="420"
        data-testid="market-reviews-table"
      >
        <el-table-column
          prop="package_id"
          :label="t('pluginMarket.reviewsColPackage')"
          min-width="140"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('pluginMarket.reviewsColRating')"
          width="120"
        >
          <template #default="{ row }">
            <span class="text-warning">{{ starsOf(row.rating) }}</span>
            <span class="ml-1 text-xs text-fg-muted">{{ row.rating }}</span>
          </template>
        </el-table-column>
        <el-table-column
          prop="content"
          :label="t('pluginMarket.reviewsColContent')"
          min-width="200"
          show-overflow-tooltip
        />
        <el-table-column
          :label="t('pluginMarket.reviewsColStatus')"
          width="100"
        >
          <template #default="{ row }">
            <el-tag size="small" :type="statusTagType(row.status)">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          prop="user_name"
          :label="t('pluginMarket.reviewsColUser')"
          min-width="120"
        />
        <el-table-column
          :label="t('pluginMarket.reviewsColTime')"
          min-width="150"
        >
          <template #default="{ row }">
            {{ formatDateTime(row.created_at) || "-" }}
          </template>
        </el-table-column>
        <el-table-column
          :label="t('pluginMarket.reviewsColActions')"
          width="110"
          fixed="right"
        >
          <template #default="{ row }">
            <el-button
              v-if="canModerate"
              size="small"
              :type="row.status === 'published' ? 'danger' : 'primary'"
              plain
              :loading="busyKey === `moderate:${row.id}`"
              :disabled="Boolean(busyKey)"
              :data-testid="`market-review-moderate-${row.id}`"
              @click="onModerate(row as MarketAdminReview)"
            >
              {{ moderateActionLabel(row.status) }}
            </el-button>
          </template>
        </el-table-column>
      </DataTable>

      <div v-if="total > filters.pageSize" class="flex justify-end">
        <el-pagination
          background
          layout="prev, pager, next"
          :total="total"
          :page-size="filters.pageSize"
          :current-page="filters.page"
          data-testid="market-reviews-pagination"
          @current-change="onPageChange"
        />
      </div>
    </template>
  </div>
</template>
