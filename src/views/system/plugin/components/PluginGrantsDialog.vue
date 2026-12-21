<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import { dialogSize } from "@/components/overlay/size";
import { isSuccess, type DetailResult } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";
import {
  pluginRuntimeApi,
  type RuntimePluginGrant,
  type RuntimePluginGrantsData
} from "@/api/system/pluginRuntime";

/**
 * 托管包授权管理弹层：读取清单声明的 permissions 与当前显式授权，
 * 按勾选结果全量替换授权（PUT /api/xadmin/plugins/<id>/grants）。
 */
defineOptions({ name: "PluginGrantsDialog" });

const props = withDefaults(
  defineProps<{
    pluginId: string;
    pluginName?: string;
    canUpdate?: boolean;
  }>(),
  { pluginName: "", canUpdate: false }
);
const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{
  saved: [grants: RuntimePluginGrant[]];
}>();

const { t } = useI18n();

const loading = ref(false);
const saving = ref(false);
const failure = ref("");
const permissions = ref<string[]>([]);
const selected = ref<string[]>([]);
const existing = ref<RuntimePluginGrant[]>([]);
const customPermission = ref("");
const reason = ref("");
let disposed = false;

const title = computed(() =>
  props.pluginName
    ? `${t("codegen.pluginGrants")} · ${props.pluginName}`
    : t("codegen.pluginGrants")
);
const grantedCount = computed(() => selected.value.length);

function uniqueNames(list: string[]): string[] {
  return [...new Set(list.map(item => item.trim()).filter(Boolean))];
}

function responseDetail(res: unknown): string {
  if (res && typeof res === "object") {
    const detail = (res as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return "";
}

function isSelected(permission: string): boolean {
  return selected.value.includes(permission);
}

function toggle(permission: string, checked: boolean) {
  if (!props.canUpdate) return;
  if (checked) {
    if (!selected.value.includes(permission)) {
      selected.value = [...selected.value, permission];
    }
    return;
  }
  selected.value = selected.value.filter(item => item !== permission);
}

function addCustomPermission() {
  if (!props.canUpdate) return;
  const value = customPermission.value.trim();
  if (!value) return;
  failure.value = "";
  if (value === "*") {
    failure.value = t("codegen.pluginGrantsWildcardDenied");
    return;
  }
  if (!permissions.value.includes(value)) {
    permissions.value = uniqueNames([...permissions.value, value]);
  }
  if (!selected.value.includes(value)) {
    selected.value = [...selected.value, value];
  }
  customPermission.value = "";
}

async function load() {
  if (!props.pluginId) return;
  loading.value = true;
  failure.value = "";
  existing.value = [];
  try {
    const [detailRes, grantsRes] = await Promise.all([
      pluginRuntimeApi.retrieve(props.pluginId),
      pluginRuntimeApi.listGrants(props.pluginId)
    ]);
    if (disposed) return;
    if (!isSuccess(detailRes)) {
      failure.value =
        responseDetail(detailRes) || t("codegen.pluginGrantsLoadFailed");
      return;
    }
    if (!isSuccess(grantsRes)) {
      failure.value =
        responseDetail(grantsRes) || t("codegen.pluginGrantsLoadFailed");
      return;
    }
    const declared = Array.isArray(detailRes.data?.manifest?.permissions)
      ? detailRes.data.manifest.permissions
      : [];
    const grants = Array.isArray(grantsRes.data?.grants)
      ? grantsRes.data.grants
      : [];
    existing.value = grants;
    permissions.value = uniqueNames([
      ...declared,
      ...grants.map(item => item.permission)
    ]);
    selected.value = grants.map(item => item.permission);
  } catch (error) {
    if (disposed) return;
    const normalized = normalizeError(error);
    failure.value = normalized.detail || t("codegen.pluginGrantsLoadFailed");
  } finally {
    if (!disposed) loading.value = false;
  }
}

async function onSave() {
  if (!props.canUpdate || saving.value) return;
  saving.value = true;
  failure.value = "";
  try {
    const res: DetailResult<RuntimePluginGrantsData> =
      await pluginRuntimeApi.setGrants(
        props.pluginId,
        uniqueNames(selected.value),
        reason.value
      );
    if (disposed) return;
    if (!isSuccess(res) || res.data?.ok === false) {
      failure.value =
        responseDetail(res) || t("codegen.pluginGrantsSaveFailed");
      message(failure.value, { type: "error" });
      return;
    }
    const grants = Array.isArray(res.data?.grants) ? res.data.grants : [];
    message(t("codegen.pluginGrantsSaved"), { type: "success" });
    emit("saved", grants);
    visible.value = false;
  } catch (error) {
    if (disposed) return;
    const normalized = normalizeError(error);
    failure.value = normalized.detail || t("codegen.pluginGrantsSaveFailed");
    message(failure.value, { type: "error" });
  } finally {
    if (!disposed) saving.value = false;
  }
}

function onClose() {
  if (saving.value) return;
  visible.value = false;
}

watch(
  () => [visible.value, props.pluginId] as const,
  () => {
    if (visible.value && props.pluginId) {
      customPermission.value = "";
      reason.value = "";
      void load();
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  disposed = true;
});
</script>

<template>
  <OverlayDialog
    v-model="visible"
    :title="title"
    :width="dialogSize('md')"
    append-to-body
    :close-on-click-modal="false"
    data-testid="plugin-grants-dialog"
  >
    <div class="flex flex-col gap-3" data-testid="plugin-grants-body">
      <el-alert
        v-if="!canUpdate"
        type="info"
        :closable="false"
        show-icon
        :title="t('codegen.pluginGrantsReadonly')"
        data-testid="plugin-grants-readonly"
      />
      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="failure"
        data-testid="plugin-grants-failure"
      />
      <div
        v-if="loading"
        class="text-sm text-fg-muted"
        data-testid="plugin-grants-loading"
      >
        {{ t("codegen.pluginLoading") }}
      </div>
      <template v-else>
        <div class="text-xs text-fg-muted">
          {{ t("codegen.pluginGrantsDesc", { count: grantedCount }) }}
        </div>
        <div
          v-if="!permissions.length"
          class="text-sm text-fg-muted"
          data-testid="plugin-grants-empty"
        >
          {{ t("codegen.pluginGrantsEmpty") }}
        </div>
        <div v-else class="flex flex-col gap-2">
          <div
            v-for="permission in permissions"
            :key="permission"
            class="flex items-center gap-2"
          >
            <el-checkbox
              :model-value="isSelected(permission)"
              :disabled="!canUpdate"
              :data-testid="`plugin-grants-item-${permission}`"
              @change="value => toggle(permission, Boolean(value))"
            >
              <span class="break-all text-sm">{{ permission }}</span>
            </el-checkbox>
          </div>
        </div>
        <div v-if="canUpdate" class="flex items-center gap-2">
          <el-input
            v-model="customPermission"
            size="small"
            :placeholder="t('codegen.pluginGrantsCustomPlaceholder')"
            data-testid="plugin-grants-custom-input"
            @keyup.enter="addCustomPermission"
          />
          <el-button
            size="small"
            data-testid="plugin-grants-add"
            @click="addCustomPermission"
          >
            {{ t("codegen.pluginGrantsAdd") }}
          </el-button>
        </div>
        <div v-if="canUpdate" class="flex flex-col gap-1">
          <span class="text-xs text-fg-muted">
            {{ t("codegen.pluginGrantsReason") }}
          </span>
          <el-input
            v-model="reason"
            size="small"
            :placeholder="t('codegen.pluginGrantsReasonPlaceholder')"
            data-testid="plugin-grants-reason"
          />
        </div>
        <div
          v-if="existing.length"
          class="text-xs text-fg-muted"
          data-testid="plugin-grants-existing"
        >
          {{
            t("codegen.pluginGrantsExisting", {
              permissions: existing.map(item => item.permission).join("、")
            })
          }}
        </div>
      </template>
    </div>
    <template #footer>
      <el-button
        :disabled="saving"
        data-testid="plugin-grants-cancel"
        @click="onClose"
      >
        {{ t("codegen.pluginGrantsCancel") }}
      </el-button>
      <el-button
        v-if="canUpdate"
        type="primary"
        :loading="saving"
        :disabled="loading"
        data-testid="plugin-grants-save"
        @click="onSave"
      >
        {{ t("codegen.pluginGrantsSave") }}
      </el-button>
    </template>
  </OverlayDialog>
</template>
