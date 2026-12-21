<script lang="ts" setup>
import OverlayDrawer from "@/components/overlay/OverlayDrawer.vue";
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { drawerSize } from "@/components/overlay/size";
import PluginRuntimeHealth from "./PluginRuntimeHealth.vue";
import PluginRuntimeTable from "./PluginRuntimeTable.vue";
import PluginGrantsDialog from "./PluginGrantsDialog.vue";
import { hasAuth } from "@/router/utils";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { isSuccess, type DetailResult } from "@/api/types";
import {
  pluginRuntimeApi,
  type RuntimePluginHealthData,
  type RuntimePluginListData,
  type RuntimePluginOperationData,
  type RuntimePluginProblem
} from "@/api/system/pluginRuntime";

/**
 * 运行时插件管理面板：只读列表 + 健康摘要 + 启停 / 重载 / 上传安装升级。
 * 以抽屉形式挂载在插件管理页（SystemPlugin）；后端端点统一挂在
 * /api/xadmin/plugins，权限点使用 SystemPlugin 下的动作码。
 */
defineOptions({ name: "PluginRuntimePanel" });

type PluginAction = "enable" | "disable" | "reload";
type UploadKind = "install" | "upgrade";

type FailureState = {
  detail: string;
  problems: RuntimePluginProblem[];
};

type InvokeOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; detail: string; problems: RuntimePluginProblem[] };

const { t } = useI18n();

const visible = ref(false);
const list = ref<RuntimePluginListData | null>(null);
const health = ref<RuntimePluginHealthData | null>(null);
const listLoading = ref(false);
const healthLoading = ref(false);
const listError = ref("");
const healthError = ref("");
const rowBusyKey = ref("");
const uploading = ref(false);
const failure = ref<FailureState | null>(null);
const installEnable = ref(false);
const installForce = ref(false);
const pendingUpload = ref<UploadKind>("install");
const grantsVisible = ref(false);
const grantsPluginId = ref("");
const grantsPluginName = ref("");
const fileInput = ref<HTMLInputElement>();
let disposed = false;

// 权限点显式消费：无权用户不渲染对应入口（避免点击后才 403）
const canHealth = hasAuth("health:SystemPlugin");
const canEnable = hasAuth("enable:SystemPlugin");
const canDisable = hasAuth("disable:SystemPlugin");
const canReload = hasAuth("reload:SystemPlugin");
const canInstall = hasAuth("install:SystemPlugin");
const canUpgrade = hasAuth("upgrade:SystemPlugin");
const canListGrants = hasAuth("listGrants:SystemPlugin");
const canUpdateGrants = hasAuth("updateGrants:SystemPlugin");
const canGrants = canListGrants;

const plugins = computed(() => list.value?.plugins ?? []);
const order = computed(() => health.value?.order ?? list.value?.order ?? []);
const busy = computed(() => Boolean(rowBusyKey.value) || uploading.value);

/** 健康与列表各自返回 problems：合并去重后统一展示 */
const problems = computed<RuntimePluginProblem[]>(() => {
  const seen = new Set<string>();
  const rows = [
    ...(health.value?.problems ?? []),
    ...(list.value?.problems ?? [])
  ];
  return rows.filter(item => {
    const key = `${item.code}|${item.package ?? ""}|${item.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
});

function isProblem(value: unknown): value is RuntimePluginProblem {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.code === "string" && typeof record.message === "string";
}

function problemsOf(source: unknown): RuntimePluginProblem[] {
  if (!source || typeof source !== "object") return [];
  const data = (source as { data?: unknown }).data;
  if (!data || typeof data !== "object") return [];
  const raw = (data as { problems?: unknown }).problems;
  return Array.isArray(raw) ? raw.filter(isProblem) : [];
}

function detailOf(source: unknown, fallback: string): string {
  if (source && typeof source === "object") {
    const detail = (source as { detail?: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) return detail;
  }
  return fallback;
}

/** 统一把「200 + 业务码」与「异常 / 非 2xx 响应」收敛为可展示的失败结果 */
async function invoke<T>(
  call: () => Promise<DetailResult<T>>,
  fallback: string
): Promise<InvokeOutcome<T>> {
  try {
    const res = await call();
    if (isSuccess(res) && res.data != null) {
      return { ok: true, data: res.data };
    }
    return {
      ok: false,
      detail: detailOf(res, fallback),
      problems: problemsOf(res)
    };
  } catch (error) {
    const normalized = normalizeError(error);
    return {
      ok: false,
      detail: normalized.detail || fallback,
      problems: problemsOf(error)
    };
  }
}

function reportFailure(outcome: {
  detail: string;
  problems: RuntimePluginProblem[];
}) {
  failure.value = { detail: outcome.detail, problems: outcome.problems };
  message(outcome.detail, { type: "error" });
}

async function loadList() {
  listLoading.value = true;
  listError.value = "";
  const outcome = await invoke(
    () => pluginRuntimeApi.list(),
    t("codegen.pluginLoadFailed")
  );
  if (disposed) return;
  listLoading.value = false;
  if (!outcome.ok) {
    listError.value = outcome.detail;
    return;
  }
  list.value = outcome.data;
}

async function loadHealth() {
  if (!canHealth) return;
  healthLoading.value = true;
  healthError.value = "";
  const outcome = await invoke(
    () => pluginRuntimeApi.health(),
    t("codegen.pluginHealthLoadFailed")
  );
  if (disposed) return;
  healthLoading.value = false;
  if (!outcome.ok) {
    healthError.value = outcome.detail;
    return;
  }
  health.value = outcome.data;
}

async function refreshAll() {
  await Promise.all([loadList(), loadHealth()]);
}

function onRefresh() {
  failure.value = null;
  void refreshAll();
}

function actionMessage(action: PluginAction, id: string): string {
  if (action === "enable") return t("codegen.pluginEnabledOk", { id });
  if (action === "disable") return t("codegen.pluginDisabledOk", { id });
  return t("codegen.pluginReloadedOk", { id });
}

async function runAction(id: string, action: PluginAction) {
  if (busy.value) return;
  rowBusyKey.value = `${id}:${action}`;
  failure.value = null;
  try {
    const outcome = await invoke(
      () => pluginRuntimeApi[action](id),
      t("codegen.pluginOperationFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(actionMessage(action, id), { type: "success" });
    await refreshAll();
  } finally {
    if (!disposed) rowBusyKey.value = "";
  }
}

function pickFile(kind: UploadKind) {
  if (uploading.value) return;
  pendingUpload.value = kind;
  fileInput.value?.click();
}

function openGrants(id: string) {
  const plugin = plugins.value.find(item => item.id === id);
  grantsPluginId.value = id;
  grantsPluginName.value = plugin?.id ? `${plugin.id}` : "";
  grantsVisible.value = true;
}

async function onGrantsSaved() {
  await refreshAll();
}

function uploadMessage(
  kind: UploadKind,
  data: RuntimePluginOperationData
): string {
  const id = data.package_id || data.id || "";
  const version = data.version || "";
  if (kind === "upgrade") {
    return t("codegen.pluginUpgradedOk", { id, version });
  }
  return t("codegen.pluginInstalledOk", { id, version });
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (!file.name.toLowerCase().endsWith(".xadminpkg")) {
    message(t("codegen.pluginFileInvalid"), { type: "warning" });
    return;
  }
  const kind = pendingUpload.value;
  uploading.value = true;
  failure.value = null;
  try {
    const outcome =
      kind === "upgrade"
        ? await invoke(
            () => pluginRuntimeApi.upgrade(file),
            t("codegen.pluginUploadFailed")
          )
        : await invoke(
            () =>
              pluginRuntimeApi.install(file, {
                enable: installEnable.value,
                force: installForce.value
              }),
            t("codegen.pluginUploadFailed")
          );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(uploadMessage(kind, outcome.data), { type: "success" });
    await refreshAll();
  } finally {
    if (!disposed) uploading.value = false;
  }
}

function open() {
  failure.value = null;
  visible.value = true;
  void refreshAll();
}

onBeforeUnmount(() => {
  disposed = true;
  uploading.value = false;
  rowBusyKey.value = "";
  if (fileInput.value) fileInput.value.value = "";
});

defineExpose({ open });
</script>

<template>
  <OverlayDrawer
    v-model="visible"
    data-testid="plugin-runtime-drawer"
    :title="t('codegen.pluginTitle')"
    :size="drawerSize('md')"
    class="max-w-[92vw]!"
  >
    <div class="flex flex-col gap-3" data-testid="plugin-runtime-panel">
      <div class="flex items-center gap-2 flex-wrap">
        <el-button
          size="small"
          :loading="listLoading"
          data-testid="plugin-refresh"
          @click="onRefresh"
        >
          {{ t("codegen.pluginRefresh") }}
        </el-button>
        <template v-if="canInstall">
          <el-checkbox
            v-model="installEnable"
            size="small"
            data-testid="plugin-install-enable"
          >
            {{ t("codegen.pluginInstallEnable") }}
          </el-checkbox>
          <el-checkbox
            v-model="installForce"
            size="small"
            data-testid="plugin-install-force"
          >
            {{ t("codegen.pluginInstallForce") }}
          </el-checkbox>
          <el-button
            size="small"
            type="primary"
            :loading="uploading"
            :disabled="uploading"
            data-testid="plugin-install"
            @click="pickFile('install')"
          >
            {{ t("codegen.pluginInstall") }}
          </el-button>
        </template>
        <el-button
          v-if="canUpgrade"
          size="small"
          type="primary"
          plain
          :loading="uploading"
          :disabled="uploading"
          data-testid="plugin-upgrade"
          @click="pickFile('upgrade')"
        >
          {{ t("codegen.pluginUpgrade") }}
        </el-button>
        <input
          ref="fileInput"
          type="file"
          accept=".xadminpkg"
          class="hidden"
          data-testid="plugin-file-input"
          @change="onFileChange"
        />
      </div>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="failure.detail"
        data-testid="plugin-failure"
      >
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>

      <div v-if="canHealth" data-testid="plugin-health">
        <PluginRuntimeHealth
          :health="health"
          :loading="healthLoading"
          :error="healthError"
        />
      </div>
      <el-alert
        v-else
        type="warning"
        :closable="false"
        show-icon
        :title="t('codegen.pluginHealthDenied')"
        data-testid="plugin-health-denied"
      />

      <div data-testid="plugin-problems">
        <div class="flex items-center gap-2 mb-1">
          <span class="font-medium">{{ t("codegen.pluginProblems") }}</span>
          <el-tag v-if="problems.length" size="small" type="warning">
            {{ problems.length }}
          </el-tag>
        </div>
        <div v-if="problems.length" class="flex flex-col gap-1">
          <el-alert
            v-for="(item, index) in problems"
            :key="`${item.code}-${index}`"
            type="warning"
            :closable="false"
            :title="`${item.code} ${item.message}`"
            :description="item.path || item.package || ''"
          />
        </div>
        <div
          v-else-if="list || health"
          class="text-xs text-(--el-text-color-secondary)"
          data-testid="plugin-problems-empty"
        >
          {{ t("codegen.pluginNoProblems") }}
        </div>
      </div>

      <div class="flex items-baseline justify-between gap-2">
        <span class="font-medium">{{ t("codegen.pluginDir") }}</span>
        <span
          v-if="list?.dir"
          class="text-xs break-all text-(--el-text-color-secondary)"
          data-testid="plugin-dir"
        >
          {{ list.dir }}
        </span>
      </div>
      <div
        v-if="order.length"
        class="text-xs break-all text-(--el-text-color-secondary)"
        data-testid="plugin-order"
      >
        {{ t("codegen.pluginOrder") }}: {{ order.join(" → ") }}
      </div>
      <el-alert
        v-if="listError"
        type="error"
        :closable="false"
        show-icon
        :title="t('codegen.pluginLoadFailed')"
        :description="listError"
        data-testid="plugin-load-error"
      />
      <div
        v-if="listLoading && !list"
        class="text-sm text-(--el-text-color-secondary)"
        data-testid="plugin-loading"
      >
        {{ t("codegen.pluginLoading") }}
      </div>
      <div
        v-else-if="!listError && list && !plugins.length"
        class="text-sm text-(--el-text-color-secondary)"
        data-testid="plugin-empty"
      >
        {{ t("codegen.pluginEmpty") }}
      </div>
      <PluginRuntimeTable
        v-else-if="plugins.length"
        :plugins="plugins"
        :can-enable="canEnable"
        :can-disable="canDisable"
        :can-reload="canReload"
        :can-grants="canGrants"
        :busy-key="rowBusyKey"
        @action="runAction"
        @grants="openGrants"
      />
      <PluginGrantsDialog
        v-if="grantsVisible"
        v-model="grantsVisible"
        :plugin-id="grantsPluginId"
        :plugin-name="grantsPluginName"
        :can-update="canUpdateGrants"
        @saved="onGrantsSaved"
      />
    </div>
  </OverlayDrawer>
</template>
