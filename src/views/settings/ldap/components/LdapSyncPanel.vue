<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { settingsLdapApi } from "@/api/system/settings";
import {
  ReReadonlyTable,
  type ReadonlyColumn
} from "@/components/ReReadonlyTable";
import { hasAuth } from "@/router/utils";
import { useConfirm } from "@/hooks/useConfirm";
import { normalizeError } from "@/utils/apiError";
import { formatDateTime } from "@/utils/format";
import { message } from "@/utils/message";
import { formatSyncSummary } from "../utils/syncSummary";

defineOptions({ name: "LdapSyncPanel" });

interface SyncResult {
  created_time: string;
  status_code: number;
  summary: Record<string, number>;
}

interface SyncTaskState {
  name: string;
  scheduled: boolean;
  enabled: boolean;
  last_run_at: string | null;
  total_run_count: number;
}

interface SyncState {
  enabled: boolean;
  auto_create: boolean;
  missing_policy: string;
  group_role_mapped: number;
  task: SyncTaskState;
  results: SyncResult[];
}

/**
 * LDAP 同步状态面板：开关 / 调度状态 + 最近若干轮摘要 + 「立即同步」。
 *
 * 只读派生数据（`sync-status`）与触发（`sync`）各有独立权限位；同步本身由
 * 后端异步投递，页面不轮询——点完刷新即可看到新摘要（eager 环境同步就地完成）。
 */
const { t } = useI18n();
const confirm = useConfirm();
const canRead = hasAuth("syncStatus:LdapServerSetting");
const canSync = hasAuth("sync:LdapServerSetting");
const loading = ref(false);
const syncing = ref(false);
const state = ref<SyncState | null>(null);
const rows = ref<SyncResult[]>([]);

const load = async () => {
  if (!canRead) return;
  loading.value = true;
  try {
    const res = await settingsLdapApi.syncStatus();
    if (isSuccess(res)) {
      state.value = (res.data ?? null) as SyncState | null;
      rows.value = state.value?.results ?? [];
    }
  } catch {
    // 同步状态是辅助信息，失败不阻断配置页
  } finally {
    loading.value = false;
  }
};

const runSync = async () => {
  if (!(await confirm(t("settingLdap.syncConfirm")))) return;
  syncing.value = true;
  try {
    const res = await settingsLdapApi.sync();
    if (!isSuccess(res)) {
      message(res.detail || t("settingLdap.syncFailed"), { type: "error" });
      return;
    }
    message(t("settingLdap.syncSubmitted"), { type: "success" });
    await load();
  } catch (error) {
    message(normalizeError(error).detail, { type: "error" });
  } finally {
    syncing.value = false;
  }
};

const taskState = computed(() => {
  const task = state.value?.task;
  if (!task?.scheduled) return t("settingLdap.taskUnscheduled");
  return task.enabled
    ? t("settingLdap.taskScheduled")
    : t("settingLdap.taskDisabled");
});

const lastRun = computed(() =>
  state.value?.task?.last_run_at
    ? formatDateTime(state.value.task.last_run_at)
    : t("settingLdap.neverRun")
);

const columns = computed<ReadonlyColumn[]>(() => [
  { slot: "createdTime", label: t("settingScim.syncTime"), minWidth: 170 },
  { prop: "status_code", label: t("settingScim.syncResult"), width: 100 },
  { slot: "summary", label: t("settingLdap.syncDetail"), minWidth: 240 }
]);

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="space-y-4">
    <div class="flex-bc flex-wrap gap-2">
      <div class="flex flex-wrap items-center gap-3">
        <el-tag :type="state?.enabled ? 'success' : 'info'" size="small">
          {{
            state?.enabled
              ? t("settingLdap.syncEnabled")
              : t("settingLdap.syncDisabled")
          }}
        </el-tag>
        <span class="text-sm text-(--el-text-color-secondary)">
          {{ t("settingLdap.taskState", { state: taskState }) }}
        </span>
        <span class="text-sm text-(--el-text-color-secondary)">
          {{ t("settingLdap.lastRun", { time: lastRun }) }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <el-button size="small" @click="load">
          {{ t("buttons.reload") }}
        </el-button>
        <el-button
          v-if="canSync"
          size="small"
          type="primary"
          :loading="syncing"
          @click="runSync"
        >
          {{ t("settingLdap.syncNow") }}
        </el-button>
      </div>
    </div>
    <ReReadonlyTable
      :columns="columns"
      :rows="rows"
      :loading="loading"
      size="small"
      :empty-text="t('settingLdap.syncEmpty')"
      :label="t('settingLdap.syncStatus')"
      data-testid="ldap-sync-status"
    >
      <template #createdTime="{ row }">
        {{ formatDateTime(row.created_time) }}
      </template>
      <template #summary="{ row }">
        {{ formatSyncSummary(row.summary) }}
      </template>
    </ReReadonlyTable>
  </div>
</template>
