<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  reportSchedulePreview,
  type ReportSchedulePlan
} from "@/extensions/dataset/api/dataset/analysis";
import { channelDisplayText, loadReportChannels } from "../utils/channels";
import { formatScheduleTime } from "../utils/reportSchedule";

defineOptions({ name: "ReportScheduleDialog" });

const props = defineProps<{ pk: string | number }>();
const { t } = useI18n();
const loading = ref(true);
const plan = ref<ReportSchedulePlan | null>(null);
const channelLabels = ref<Record<string, string>>({});

const FREQUENCY_KEYS: Record<string, string> = {
  daily: "dataReport.daily",
  weekly: "dataReport.weekly",
  monthly: "dataReport.monthly"
};
const WEEKDAY_KEYS = [
  "dataReport.weekday0",
  "dataReport.weekday1",
  "dataReport.weekday2",
  "dataReport.weekday3",
  "dataReport.weekday4",
  "dataReport.weekday5",
  "dataReport.weekday6"
];
const STATUS_KEYS: Record<string, string> = {
  SUCCESS: "dataReport.scheduleStatusSuccess",
  SUCCESS_WITH_DELIVERY_ERROR: "dataReport.scheduleStatusDeliveryError",
  SUCCESS_WITH_EMAIL_ERROR: "dataReport.scheduleStatusDeliveryError",
  FAILURE: "dataReport.scheduleStatusFailure"
};

const channelText = (value: string) =>
  channelDisplayText(value, channelLabels.value, t);
const frequencyText = computed(() => {
  const value = plan.value?.frequency || "daily";
  const key = FREQUENCY_KEYS[value];
  return key ? t(key) : value;
});
const weekdayText = computed(() => {
  const index = Math.min(Math.max(plan.value?.weekday ?? 0, 0), 6);
  return t(WEEKDAY_KEYS[index]);
});
const statusText = computed(() => {
  const value = plan.value?.last_status || "";
  if (!value) return t("dataReport.scheduleNever");
  const key = STATUS_KEYS[value];
  return key ? t(key) : value;
});
const nextRunText = computed(
  () =>
    formatScheduleTime(plan.value?.next_run_at) || t("dataReport.scheduleNever")
);
const lastRunText = computed(
  () =>
    formatScheduleTime(plan.value?.last_run_at) || t("dataReport.scheduleNever")
);
const recipientCount = computed(
  () =>
    (plan.value?.recipients_count ?? 0) + (plan.value?.im_recipients_count ?? 0)
);

onMounted(async () => {
  const [res, channels] = await Promise.all([
    reportSchedulePreview(props.pk).catch(() => null),
    loadReportChannels()
  ]);
  if (res && isSuccess(res)) {
    plan.value = res.data ?? null;
  }
  channelLabels.value = channels.labels;
  loading.value = false;
});
</script>

<template>
  <div v-loading="loading" class="space-y-3" data-testid="report-schedule">
    <el-alert
      v-if="plan && !plan.valid"
      type="warning"
      :closable="false"
      show-icon
      :title="t('dataReport.scheduleInvalid')"
      data-testid="report-schedule-invalid"
    />
    <el-alert
      v-else-if="plan && !plan.is_active"
      type="info"
      :closable="false"
      show-icon
      :title="t('dataReport.scheduleInactive')"
      data-testid="report-schedule-inactive"
    />

    <el-descriptions v-if="plan" :column="2" border size="small">
      <el-descriptions-item :label="t('dataReport.scheduleMode')">
        {{
          plan.mode === "cron"
            ? t("dataReport.scheduleModeCron")
            : t("dataReport.scheduleModeFrequency")
        }}
      </el-descriptions-item>
      <el-descriptions-item
        v-if="plan.mode === 'cron'"
        :label="t('dataReport.cronExpression')"
      >
        {{ plan.cron_expression || t("dataReport.scheduleNever") }}
      </el-descriptions-item>
      <template v-else>
        <el-descriptions-item :label="t('dataReport.frequency')">
          {{ frequencyText }}
        </el-descriptions-item>
        <el-descriptions-item :label="t('dataReport.sendTime')">
          {{ plan.send_time || t("dataReport.scheduleNever") }}
        </el-descriptions-item>
        <el-descriptions-item
          v-if="plan.frequency === 'weekly'"
          :label="t('dataReport.scheduleWeekday')"
        >
          {{ weekdayText }}
        </el-descriptions-item>
        <el-descriptions-item
          v-if="plan.frequency === 'monthly'"
          :label="t('dataReport.scheduleMonthDay')"
        >
          {{ plan.month_day }}
        </el-descriptions-item>
      </template>
      <el-descriptions-item :label="t('dataReport.scheduleNextRun')">
        {{ nextRunText }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataReport.scheduleLastRun')">
        {{ lastRunText }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataReport.lastStatus')">
        {{ statusText }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataReport.scheduleRecipients')">
        {{ recipientCount }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('dataReport.notifyChannels')">
        <div class="flex flex-wrap gap-1">
          <el-tag
            v-for="channel in plan.channels ?? []"
            :key="channel"
            size="small"
          >
            {{ channelText(channel) }}
          </el-tag>
          <span v-if="!(plan.channels ?? []).length">—</span>
        </div>
      </el-descriptions-item>
    </el-descriptions>

    <el-empty
      v-else-if="!loading"
      :description="t('dataReport.scheduleLoadFailed')"
    />
  </div>
</template>
