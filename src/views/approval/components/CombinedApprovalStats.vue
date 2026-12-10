<script lang="ts" setup>
import { isSuccess } from "@/api/types";
import { computed, onActivated, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { approvalApi } from "@/api/approval/approval";
import { approvalInstanceApi } from "@/api/approval/approvalFlow";
import { StatGrid, type StatItem } from "@/components/ReStat";
import { registerApprovalStatsRefresh } from "@/utils/approvalStats";

defineOptions({ name: "CombinedApprovalStats" });

/**
 * 统一审批统计卡：并行加载「轻量敏感操作审批」与「流程审批」两轨统计并求和。
 *
 * 权限按轨收口：无某轨 stats 权限时该轨不请求也不计入（数字不会越权暴露）；
 * 平均审批时长仅轻量审批提供，因此在轻量轨可见时展示。两轨都失败时展示 "—"。
 */
type StatsData = {
  days: number;
  submitted: number;
  approved: number;
  rejected: number;
  avg_approval_seconds?: number | null;
  pending: number;
};

const { t } = useI18n();
const lightAllowed = computed(() => hasAuth("stats:SystemApprovalRequest"));
const flowAllowed = computed(() => hasAuth("stats:SystemApprovalInstance"));
const allowed = computed(() => lightAllowed.value || flowAllowed.value);

const loading = ref(false);
const loadFailed = ref(false);
const merged = ref<StatsData>({
  days: 30,
  submitted: 0,
  approved: 0,
  rejected: 0,
  pending: 0,
  avg_approval_seconds: null
});

const avgDuration = computed(() => {
  const seconds = merged.value.avg_approval_seconds;
  if (seconds == null) return "—";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
});

const statItems = computed<StatItem[]>(() => {
  const items: StatItem[] = [
    {
      key: "submitted",
      label: t("approval.statsSubmitted"),
      value: loadFailed.value ? "—" : merged.value.submitted
    },
    {
      key: "approved",
      label: t("approval.statsApproved"),
      value: loadFailed.value ? "—" : merged.value.approved
    },
    {
      key: "rejected",
      label: t("approval.statsRejected"),
      value: loadFailed.value ? "—" : merged.value.rejected
    },
    {
      key: "pending",
      label: t("approval.statsPending"),
      value: loadFailed.value ? "—" : merged.value.pending
    }
  ];
  if (lightAllowed.value) {
    items.push({
      key: "avg",
      label: t("approval.statsAvgDuration"),
      text: avgDuration.value
    });
  }
  return items;
});

async function fetchStats() {
  if (!allowed.value) return;
  loading.value = true;
  const tasks: Array<Promise<{ data?: StatsData } | null>> = [];
  if (lightAllowed.value) {
    tasks.push(
      approvalApi
        .stats()
        .then(res =>
          isSuccess(res) && res.data ? { data: res.data as StatsData } : null
        )
        .catch(() => null)
    );
  }
  if (flowAllowed.value) {
    tasks.push(
      approvalInstanceApi
        .stats()
        .then(res =>
          isSuccess(res) && res.data ? { data: res.data as StatsData } : null
        )
        .catch(() => null)
    );
  }
  const results = await Promise.all(tasks);
  const next: StatsData = {
    days: 30,
    submitted: 0,
    approved: 0,
    rejected: 0,
    pending: 0,
    avg_approval_seconds: null
  };
  let succeeded = false;
  for (const result of results) {
    if (!result?.data) continue;
    succeeded = true;
    next.days = result.data.days ?? next.days;
    next.submitted += result.data.submitted ?? 0;
    next.approved += result.data.approved ?? 0;
    next.rejected += result.data.rejected ?? 0;
    next.pending += result.data.pending ?? 0;
    if (result.data.avg_approval_seconds != null) {
      next.avg_approval_seconds = result.data.avg_approval_seconds;
    }
  }
  merged.value = next;
  loadFailed.value = !succeeded;
  loading.value = false;
}

let unregister: (() => void) | undefined;

onMounted(() => {
  fetchStats();
  unregister = registerApprovalStatsRefresh(fetchStats);
});

onActivated(fetchStats);
onUnmounted(() => unregister?.());

defineExpose({ refresh: fetchStats });
</script>

<template>
  <el-card v-if="allowed" v-loading="loading" shadow="never" class="mb-2">
    <el-alert
      type="info"
      :closable="false"
      :title="t('approval.statsCombinedTip', { n: merged.days })"
      class="mb-2"
    />
    <StatGrid
      :items="statItems"
      :columns="lightAllowed ? 5 : 4"
      :sm-columns="3"
    />
  </el-card>
</template>
