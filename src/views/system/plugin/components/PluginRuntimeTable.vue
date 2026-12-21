<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import type { RuntimePluginItem } from "@/api/system/pluginRuntime";

/** 运行时插件列表（只读字段 + 启停 / 重载行操作，权限由父级按权限码传入）。 */
defineOptions({ name: "PluginRuntimeTable" });

type PluginAction = "enable" | "disable" | "reload";

withDefaults(
  defineProps<{
    plugins: RuntimePluginItem[];
    canEnable?: boolean;
    canDisable?: boolean;
    canReload?: boolean;
    canGrants?: boolean;
    busyKey?: string;
  }>(),
  {
    canEnable: false,
    canDisable: false,
    canReload: false,
    canGrants: false,
    busyKey: ""
  }
);

const emit = defineEmits<{
  action: [id: string, action: PluginAction];
  grants: [id: string];
}>();

const { t } = useI18n();

function stateLabel(state: string): string {
  if (state === "enabled") return t("codegen.pluginStateEnabled");
  if (state === "disabled") return t("codegen.pluginStateDisabled");
  if (state === "discovered") return t("codegen.pluginStateDiscovered");
  if (state === "invalid") return t("codegen.pluginStateInvalid");
  if (state === "error" || state === "failed") {
    return t("codegen.pluginStateError");
  }
  return state || "-";
}

function stateTagType(
  state: string
): "success" | "info" | "warning" | "danger" {
  if (state === "enabled") return "success";
  if (state === "invalid" || state === "error" || state === "failed") {
    return "danger";
  }
  if (state === "discovered" || state === "disabled") return "info";
  return "warning";
}
</script>

<template>
  <DataTable
    :data="plugins"
    :label="t('codegen.pluginTitle')"
    size="small"
    max-height="360"
    data-testid="plugin-table"
  >
    <el-table-column
      prop="id"
      :label="t('codegen.pluginColId')"
      min-width="120"
    />
    <el-table-column
      prop="version"
      :label="t('codegen.pluginColVersion')"
      width="90"
    />
    <el-table-column :label="t('codegen.pluginColState')" width="100">
      <template #default="{ row }">
        <el-tag size="small" :type="stateTagType(row.state)">
          {{ stateLabel(row.state) }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.pluginColEnabled')"
      width="90"
      align="center"
    >
      <template #default="{ row }">
        <el-tag size="small" :type="row.enabled ? 'success' : 'info'">
          {{
            row.enabled
              ? t("codegen.pluginEnabledYes")
              : t("codegen.pluginEnabledNo")
          }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.pluginColPath')"
      min-width="180"
      show-overflow-tooltip
    >
      <template #default="{ row }">
        <span class="break-all">{{ row.path || "-" }}</span>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.pluginColError')"
      min-width="150"
      show-overflow-tooltip
    >
      <template #default="{ row }">
        {{ row.error || "-" }}
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.pluginColActions')"
      width="300"
      fixed="right"
    >
      <template #default="{ row }">
        <div class="flex items-center gap-1 flex-wrap">
          <el-button
            v-if="canEnable"
            size="small"
            type="success"
            plain
            :loading="busyKey === `${row.id}:enable`"
            :disabled="Boolean(busyKey) || !row.available || row.enabled"
            :data-testid="`plugin-enable-${row.id}`"
            @click="emit('action', String(row.id), 'enable')"
          >
            {{ t("codegen.pluginEnable") }}
          </el-button>
          <el-button
            v-if="canDisable"
            size="small"
            type="warning"
            plain
            :loading="busyKey === `${row.id}:disable`"
            :disabled="Boolean(busyKey) || !row.available || !row.enabled"
            :data-testid="`plugin-disable-${row.id}`"
            @click="emit('action', String(row.id), 'disable')"
          >
            {{ t("codegen.pluginDisable") }}
          </el-button>
          <el-button
            v-if="canReload"
            size="small"
            plain
            :loading="busyKey === `${row.id}:reload`"
            :disabled="Boolean(busyKey) || !row.available"
            :data-testid="`plugin-reload-${row.id}`"
            @click="emit('action', String(row.id), 'reload')"
          >
            {{ t("codegen.pluginReload") }}
          </el-button>
          <el-button
            v-if="canGrants"
            size="small"
            plain
            :disabled="Boolean(busyKey)"
            :data-testid="`plugin-grants-${row.id}`"
            @click="emit('grants', String(row.id))"
          >
            {{ t("codegen.pluginGrants") }}
          </el-button>
        </div>
      </template>
    </el-table-column>
  </DataTable>
</template>
