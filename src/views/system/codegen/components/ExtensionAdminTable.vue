<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import type { InstalledExtension } from "@/api/system/extensionAdmin";
import type { RuntimeExtensionLoadState } from "@/plugins/runtimeExtensions";
import { extensionRowKey } from "../utils/extensionAdmin";

/**
 * 运行时扩展列表（只读字段 + 移除行操作，权限由父级按权限码传入）。
 * 服务端目录决定有哪些行；`loadStates` 是这些扩展在当前页面的实际加载结果。
 */
defineOptions({ name: "CodegenExtensionAdminTable" });

const props = withDefaults(
  defineProps<{
    extensions: InstalledExtension[];
    canRemove?: boolean;
    busyKey?: string;
    loadStates?: RuntimeExtensionLoadState[];
  }>(),
  {
    canRemove: false,
    busyKey: "",
    loadStates: () => []
  }
);

const emit = defineEmits<{
  remove: [id: string, version: string];
}>();

const { t } = useI18n();

function trustLabel(trust: string): string {
  if (trust === "trusted") return t("codegen.extensionTrustTrusted");
  if (trust === "untrusted") return t("codegen.extensionTrustUntrusted");
  if (trust === "unsigned") return t("codegen.extensionTrustUnsigned");
  return trust || "-";
}

function trustTagType(
  trust: string
): "success" | "info" | "warning" | "danger" {
  if (trust === "trusted") return "success";
  if (trust === "untrusted") return "danger";
  return "info";
}

// 插槽里的 row 是 DataTable 的 DefaultRow，这里只取定位加载结果所需的两个字段。
/** 本页加载状态：优先按 id + version 精确匹配，再回退按 id 匹配 */
function runtimeStateOf(
  id: string,
  version: string
): RuntimeExtensionLoadState | undefined {
  return (
    props.loadStates.find(
      state => state.id === id && state.version === version
    ) ?? props.loadStates.find(state => state.id === id)
  );
}

function runtimeStateLabel(id: string, version: string): string {
  const state = runtimeStateOf(id, version);
  if (!state) return t("codegen.extensionRuntimeNotLoaded");
  return state.status === "loaded"
    ? t("codegen.extensionRuntimeLoaded")
    : t("codegen.extensionRuntimeFailed");
}

function runtimeTagType(
  id: string,
  version: string
): "success" | "info" | "warning" {
  const state = runtimeStateOf(id, version);
  if (!state) return "info";
  return state.status === "loaded" ? "success" : "warning";
}

/** 加载失败的原因经原生 title 暴露，便于定位 */
function runtimeStateTitle(id: string, version: string): string | undefined {
  const state = runtimeStateOf(id, version);
  if (!state || state.status === "loaded") return undefined;
  return [state.code, state.error].filter(Boolean).join(" ") || undefined;
}
</script>

<template>
  <DataTable
    :data="extensions"
    :label="t('codegen.extensionTitle')"
    size="small"
    max-height="360"
    data-testid="extension-table"
  >
    <el-table-column
      prop="id"
      :label="t('codegen.extensionColId')"
      min-width="120"
    />
    <el-table-column
      prop="version"
      :label="t('codegen.extensionColVersion')"
      width="90"
    />
    <el-table-column :label="t('codegen.extensionColTrust')" width="100">
      <template #default="{ row }">
        <el-tag size="small" :type="trustTagType(row.trust)">
          {{ trustLabel(row.trust) }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.extensionColSigned')"
      width="90"
      align="center"
    >
      <template #default="{ row }">
        <el-tag size="small" :type="row.signed ? 'success' : 'info'">
          {{
            row.signed
              ? t("codegen.extensionSignedYes")
              : t("codegen.extensionSignedNo")
          }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      prop="layout"
      :label="t('codegen.extensionColLayout')"
      width="100"
    />
    <el-table-column
      :label="t('codegen.extensionColRuntimeState')"
      width="110"
      align="center"
    >
      <template #default="{ row }">
        <el-tag
          size="small"
          :type="runtimeTagType(row.id, row.version)"
          :title="runtimeStateTitle(row.id, row.version)"
          :data-testid="`extension-runtime-${row.id}-${row.version}`"
        >
          {{ runtimeStateLabel(row.id, row.version) }}
        </el-tag>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.extensionColPath')"
      min-width="180"
      show-overflow-tooltip
    >
      <template #default="{ row }">
        <span class="break-all">{{ row.path || "-" }}</span>
      </template>
    </el-table-column>
    <el-table-column
      :label="t('codegen.extensionColActions')"
      width="100"
      fixed="right"
    >
      <template #default="{ row }">
        <el-button
          v-if="canRemove"
          size="small"
          type="danger"
          plain
          :loading="busyKey === extensionRowKey(row.id, row.version)"
          :disabled="Boolean(busyKey)"
          :data-testid="`extension-remove-${row.id}-${row.version}`"
          @click="emit('remove', String(row.id), String(row.version))"
        >
          {{ t("codegen.extensionRemove") }}
        </el-button>
      </template>
    </el-table-column>
  </DataTable>
</template>
