<script lang="ts" setup>
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketPluginReviewSummary,
  PluginMarketProblem
} from "@/api/system/pluginMarket";
import { formatDateTime, invokeMarket } from "../utils/market";

/** 详情内的评价概览、最近评价列表与提交表单 */
defineOptions({ name: "MarketReviewPanel" });

const props = defineProps<{
  packageId: string;
  reviews: MarketPluginReviewSummary;
  canReview: boolean;
}>();

const emit = defineEmits<{
  submitted: [];
}>();

const { t } = useI18n();

const rating = ref(0);
const content = ref("");
const submitting = ref(false);
const formError = ref("");
const problems = ref<PluginMarketProblem[]>([]);
let disposed = false;

const averageText = computed(() => {
  const average = props.reviews.average;
  return average == null ? t("pluginMarket.noRating") : average.toFixed(1);
});

function starsOf(value: number): string {
  const count = Math.max(0, Math.min(5, Math.round(value)));
  return "★".repeat(count);
}

function validate(): string {
  if (rating.value < 1 || rating.value > 5) {
    return t("pluginMarket.reviewRatingRequired");
  }
  if (content.value.length > 2000) {
    return t("pluginMarket.reviewContentTooLong");
  }
  return "";
}

async function onSubmit() {
  if (submitting.value) return;
  formError.value = validate();
  problems.value = [];
  if (formError.value) {
    message(formError.value, { type: "warning" });
    return;
  }
  submitting.value = true;
  const outcome = await invokeMarket(
    () =>
      pluginMarketApi.submitReview(props.packageId, {
        rating: rating.value,
        content: content.value.trim()
      }),
    t("pluginMarket.reviewSubmitFailed")
  );
  if (disposed) return;
  submitting.value = false;
  if (!outcome.ok) {
    formError.value = outcome.detail;
    problems.value = outcome.problems;
    message(outcome.detail, { type: "error" });
    return;
  }
  message(t("pluginMarket.reviewSubmitOk"), { type: "success" });
  rating.value = 0;
  content.value = "";
  emit("submitted");
}

onBeforeUnmount(() => {
  disposed = true;
  submitting.value = false;
});
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="market-reviews">
    <div class="flex-bc gap-2">
      <span class="font-medium">{{ t("pluginMarket.reviewsTitle") }}</span>
      <span class="text-xs text-fg-muted">
        {{ t("pluginMarket.reviewsCount", { count: reviews.count }) }}
      </span>
    </div>

    <div
      class="flex items-center gap-2 text-sm"
      data-testid="market-reviews-summary"
    >
      <span class="text-fg-muted">{{ t("pluginMarket.reviewsAverage") }}</span>
      <span class="font-medium">{{ averageText }}</span>
    </div>

    <div
      v-if="!reviews.items.length"
      class="text-sm text-fg-muted"
      data-testid="market-reviews-empty"
    >
      {{ t("pluginMarket.reviewsEmpty") }}
    </div>
    <div v-else class="flex flex-col gap-2">
      <div
        v-for="item in reviews.items"
        :key="item.id"
        class="flex flex-col gap-1 rounded-md border border-(--el-border-color-lighter) p-2"
        data-testid="market-review-item"
      >
        <div class="flex-bc gap-2 text-xs text-fg-muted">
          <span>{{ item.user_name }}</span>
          <span>{{ formatDateTime(item.created_at) }}</span>
        </div>
        <div
          class="text-sm text-warning"
          :aria-label="t('pluginMarket.reviewStarLabel', { star: item.rating })"
        >
          {{ starsOf(item.rating) }}
        </div>
        <p class="text-sm whitespace-pre-wrap wrap-break-word">
          {{ item.content }}
        </p>
      </div>
    </div>

    <el-alert
      v-if="!canReview"
      type="info"
      :closable="false"
      show-icon
      :title="t('pluginMarket.reviewDenied')"
      data-testid="market-review-denied"
    />
    <div v-else class="flex flex-col gap-2" data-testid="market-review-form">
      <span class="text-sm font-medium">
        {{ t("pluginMarket.reviewFormTitle") }}
      </span>
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-sm text-fg-muted">
          {{ t("pluginMarket.reviewRating") }}
        </span>
        <el-button
          v-for="star in 5"
          :key="star"
          size="small"
          plain
          :type="star <= rating ? 'warning' : 'info'"
          :aria-label="t('pluginMarket.reviewStarLabel', { star })"
          :data-testid="`market-review-star-${star}`"
          @click="rating = star"
        >
          {{ star <= rating ? "★" : "☆" }}
        </el-button>
      </div>
      <el-input
        v-model="content"
        type="textarea"
        :rows="4"
        maxlength="2000"
        show-word-limit
        :placeholder="t('pluginMarket.reviewContentPlaceholder')"
        data-testid="market-review-content"
      />
      <div
        v-if="formError"
        class="text-xs text-danger"
        data-testid="market-review-error"
      >
        {{ formError }}
      </div>
      <el-alert
        v-if="problems.length"
        type="error"
        :closable="false"
        :title="t('pluginMarket.reviewSubmitFailed')"
      >
        <div
          v-for="(item, index) in problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>
      <div>
        <el-button
          type="primary"
          :loading="submitting"
          :disabled="submitting"
          data-testid="market-review-submit"
          @click="onSubmit"
        >
          {{ t("pluginMarket.reviewSubmit") }}
        </el-button>
      </div>
    </div>
  </div>
</template>
