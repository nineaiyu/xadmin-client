<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import type { InstalledExtension } from "@/api/system/extensionAdmin";

/** 运行时扩展列表（只读字段 + 移除行操作，权限由父级按权限码传入）。 */
defineOptions({ name: "CodegenExtensionAdminTable" });

withDefaults(
  defineProps<{
    extensions: InstalledExtension[];
    canRemove?: boolean;
    busyKey?: string;
  }>(),
  {
    canRemove: false,
    busyKey: ""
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
          :loading="busyKey === `${row.id}:${row.version}`"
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
