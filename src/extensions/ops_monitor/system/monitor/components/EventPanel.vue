<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { formatDateTime } from "@/utils/format";
import { isSuccess } from "@/api/types";
import { createRequestSeqGuard } from "@/utils/requestSeq";
import {
  monitorApi,
  type MonitorErrorEvent,
  type MonitorTaskEvent
} from "@/extensions/ops_monitor/api/system/monitor";
import {
  ReReadonlyTable,
  type ReadonlyColumn
} from "@/components/ReReadonlyTable";
import { hasAuth } from "@/router/utils";
import { RANGE_LABEL_KEYS } from "../utils/format";

defineOptions({ name: "MonitorEventPanel" });

const { t } = useI18n();

// 标签词条与趋势图共用（range1h/range24h/…）；事件查询后端仅支持
// 1h/24h/7d/30d（无 6h），从共享键中显式过滤排除
const EVENT_RANGES = Object.keys(RANGE_LABEL_KEYS).filter(key => key !== "6h");

const activeKind = ref<"error" | "task">("error");
const range = ref("24h");
const loading = ref(false);
const errorRows = ref<MonitorErrorEvent[]>([]);
const taskRows = ref<MonitorTaskEvent[]>([]);
/** 事件面板独立权限点：无权限时不发请求，也不把 403 伪装成「无异常」 */
const canReadEvents = hasAuth("events:SystemMonitor");
const errorFailed = ref(false);
const taskFailed = ref(false);
/** 请求序号：快速切区间 / 连点刷新时旧响应不得覆盖新结果，也不得提前收口加载态 */
const fetchSeq = createRequestSeqGuard();

const fetchEvents = async () => {
  if (!canReadEvents) return;
  const ticket = fetchSeq.start();
  loading.value = true;
  errorFailed.value = false;
  taskFailed.value = false;
  try {
    // 两类事件独立展示，单个接口失败不拖垮另一类
    const results = await Promise.allSettled([
      monitorApi.events({ kind: "error", range: range.value }),
      monitorApi.events({ kind: "task", range: range.value })
    ]);
    if (!fetchSeq.isLatest(ticket)) return;
    // 业务码失败（HTTP 200 + code≠1000）与请求失败同口径：保留旧数据并标记失败
    if (results[0].status === "fulfilled" && isSuccess(results[0].value))
      errorRows.value = results[0].value.data.results;
    else errorFailed.value = true;
    if (results[1].status === "fulfilled" && isSuccess(results[1].value))
      taskRows.value = results[1].value.data.results;
    else taskFailed.value = true;
  } finally {
    if (fetchSeq.isLatest(ticket)) loading.value = false;
  }
};

const onRangeChange = () => fetchEvents();

/** 面板内嵌密集表：显式取紧凑档（此处密度优先于与列表页行高对齐） */
const errorColumns = computed<ReadonlyColumn[]>(() => [
  {
    prop: "created_time",
    label: t("systemMonitor.time"),
    width: 170,
    formatter: (row: { created_time?: string }) =>
      formatDateTime(row.created_time)
  },
  {
    prop: "module",
    label: t("systemMonitor.module"),
    minWidth: 140,
    showOverflowTooltip: true
  },
  {
    prop: "path",
    label: t("systemMonitor.path"),
    minWidth: 200,
    showOverflowTooltip: true
  },
  { prop: "method", label: t("systemMonitor.method"), width: 80 },
  { label: t("systemMonitor.bizCode"), width: 90, slot: "status_code" },
  { label: t("systemMonitor.cost"), width: 100, slot: "exec_time" },
  { prop: "creator__username", label: t("systemMonitor.creator"), width: 110 },
  { prop: "ipaddress", label: t("systemMonitor.ip"), width: 130 }
]);

const taskColumns = computed<ReadonlyColumn[]>(() => [
  {
    prop: "name",
    label: t("systemMonitor.taskName"),
    minWidth: 200,
    showOverflowTooltip: true
  },
  { label: t("systemMonitor.taskState"), width: 120, slot: "status" },
  {
    prop: "date_start",
    label: t("systemMonitor.taskStart"),
    width: 180,
    formatter: (row: { date_start?: string }) => formatDateTime(row.date_start)
  },
  {
    prop: "date_finished",
    label: t("systemMonitor.taskFinished"),
    width: 180,
    formatter: (row: { date_finished?: string }) =>
      formatDateTime(row.date_finished)
  }
]);

onMounted(fetchEvents);

defineExpose({ refresh: fetchEvents });
</script>

<template>
  <el-card shadow="never" data-testid="monitor-event-panel">
    <template #header>
      <div class="flex flex-wrap items-center gap-3">
        <span>{{ t("systemMonitor.events") }}</span>
        <el-radio-group v-model="range" size="small" @change="onRangeChange">
          <el-radio-button
            v-for="item in EVENT_RANGES"
            :key="item"
            :value="item"
          >
            {{ t(`systemMonitor.${RANGE_LABEL_KEYS[item]}`) }}
          </el-radio-button>
        </el-radio-group>
        <div class="flex-1" />
        <el-button link type="primary" :loading="loading" @click="fetchEvents">
          {{ t("systemMonitor.refresh") }}
        </el-button>
      </div>
    </template>
    <el-alert
      v-if="!canReadEvents"
      :title="t('systemMonitor.eventsDenied')"
      type="warning"
      :closable="false"
      show-icon
    />
    <el-tabs v-else v-model="activeKind">
      <el-tab-pane :label="t('systemMonitor.errorEvents')" name="error">
        <ReReadonlyTable
          :columns="errorColumns"
          :rows="errorRows"
          :loading="loading"
          size="small"
          :empty-text="
            errorFailed
              ? t('systemMonitor.eventsLoadFailed')
              : t('systemMonitor.noErrorEvent')
          "
        >
          <template #status_code="{ row }">
            <el-tag type="danger" size="small">{{ row.status_code }}</el-tag>
          </template>
          <template #exec_time="{ row }">
            {{
              typeof row.exec_time === "number"
                ? `${Number(row.exec_time).toFixed(3)}s`
                : "—"
            }}
          </template>
        </ReReadonlyTable>
      </el-tab-pane>
      <el-tab-pane :label="t('systemMonitor.taskEvents')" name="task">
        <ReReadonlyTable
          :columns="taskColumns"
          :rows="taskRows"
          :loading="loading"
          size="small"
          :empty-text="
            taskFailed
              ? t('systemMonitor.eventsLoadFailed')
              : t('systemMonitor.taskNoFailures')
          "
        >
          <template #status="{ row }">
            <el-tag
              :type="row.status === 'FAILURE' ? 'danger' : 'warning'"
              size="small"
            >
              {{ row.status }}
            </el-tag>
          </template>
        </ReReadonlyTable>
      </el-tab-pane>
    </el-tabs>
  </el-card>
</template>
