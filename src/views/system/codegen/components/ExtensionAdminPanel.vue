<script lang="ts" setup>
import OverlayDrawer from "@/components/overlay/OverlayDrawer.vue";
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { drawerSize } from "@/components/overlay/size";
import ExtensionAdminTable from "./ExtensionAdminTable.vue";
import { hasAuth } from "@/router/utils";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { isSuccess, type DetailResult } from "@/api/types";
import {
  extensionAdminApi,
  type ExtensionAdminListData,
  type ExtensionAdminProblem,
  type ExtensionInstallData,
  type ExtensionRemoveData
} from "@/api/system/extensionAdmin";
import {
  extensionRowKey,
  isExtensionArchive,
  mergeExtensionProblems
} from "../utils/extensionAdmin";

/**
 * 运行时扩展管理面板：已安装扩展列表 + zip 上传安装 + 移除。
 * 以抽屉形式挂载在代码生成页，不新增菜单与路由；后端端点统一挂在
 * /api/xadmin/extensions-admin，权限点挂在 SystemCodeGen 页面下。
 */
defineOptions({ name: "CodegenExtensionAdminPanel" });

type FailureState = {
  detail: string;
  problems: ExtensionAdminProblem[];
};

type InvokeOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; detail: string; problems: ExtensionAdminProblem[] };

const { t } = useI18n();

const visible = ref(false);
const list = ref<ExtensionAdminListData | null>(null);
const listLoading = ref(false);
const listError = ref<FailureState | null>(null);
const failure = ref<FailureState | null>(null);
const uploading = ref(false);
const rowBusyKey = ref("");
const installForce = ref(false);
const fileInput = ref<HTMLInputElement>();
let disposed = false;

// 权限点显式消费：无权用户不渲染对应入口（避免点击后才 403）
const canList = hasAuth("list:ExtensionAdmin");
const canInstall = hasAuth("install:ExtensionAdmin");
const canRemove = hasAuth("remove:ExtensionAdmin");

const extensions = computed(() => list.value?.extensions ?? []);
const listProblems = computed<ExtensionAdminProblem[]>(() =>
  mergeExtensionProblems(list.value?.problems)
);
const busy = computed(() => Boolean(rowBusyKey.value) || uploading.value);

function isProblem(value: unknown): value is ExtensionAdminProblem {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.code === "string" && typeof record.message === "string";
}

function problemsOf(source: unknown): ExtensionAdminProblem[] {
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
  problems: ExtensionAdminProblem[];
}) {
  failure.value = { detail: outcome.detail, problems: outcome.problems };
  message(outcome.detail, { type: "error" });
}

async function loadList() {
  if (!canList) return;
  listLoading.value = true;
  listError.value = null;
  const outcome = await invoke(
    () => extensionAdminApi.list(),
    t("codegen.extensionLoadFailed")
  );
  if (disposed) return;
  listLoading.value = false;
  if (!outcome.ok) {
    listError.value = { detail: outcome.detail, problems: outcome.problems };
    return;
  }
  list.value = outcome.data;
}

function onRefresh() {
  failure.value = null;
  void loadList();
}

function pickFile() {
  if (uploading.value) return;
  fileInput.value?.click();
}

function installedMessage(data: ExtensionInstallData): string {
  return t("codegen.extensionInstalledOk", {
    id: data.id || "",
    version: data.version || ""
  });
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (!isExtensionArchive(file)) {
    message(t("codegen.extensionFileInvalid"), { type: "warning" });
    return;
  }
  uploading.value = true;
  failure.value = null;
  try {
    const outcome = await invoke(
      () => extensionAdminApi.install(file, { force: installForce.value }),
      t("codegen.extensionUploadFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(installedMessage(outcome.data), { type: "success" });
    await loadList();
  } finally {
    if (!disposed) uploading.value = false;
  }
}

function removedMessage(data: ExtensionRemoveData): string {
  return t("codegen.extensionRemovedOk", { id: data.id || "" });
}

async function onRemove(id: string, version: string) {
  if (busy.value) return;
  rowBusyKey.value = extensionRowKey(id, version);
  failure.value = null;
  try {
    const outcome = await invoke(
      () => extensionAdminApi.remove(id, version),
      t("codegen.extensionOperationFailed")
    );
    if (disposed) return;
    if (!outcome.ok) {
      reportFailure(outcome);
      return;
    }
    message(removedMessage(outcome.data), { type: "success" });
    await loadList();
  } finally {
    if (!disposed) rowBusyKey.value = "";
  }
}

function open() {
  failure.value = null;
  listError.value = null;
  visible.value = true;
  if (canList) void loadList();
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
    data-testid="extension-admin-drawer"
    :title="t('codegen.extensionTitle')"
    :size="drawerSize('md')"
    class="max-w-[92vw]!"
  >
    <div class="flex flex-col gap-3" data-testid="extension-admin-panel">
      <div class="flex items-center gap-2 flex-wrap">
        <el-button
          size="small"
          :loading="listLoading"
          :disabled="!canList"
          data-testid="extension-refresh"
          @click="onRefresh"
        >
          {{ t("codegen.extensionRefresh") }}
        </el-button>
        <template v-if="canInstall">
          <el-checkbox
            v-model="installForce"
            size="small"
            data-testid="extension-install-force"
          >
            {{ t("codegen.extensionInstallForce") }}
          </el-checkbox>
          <el-button
            size="small"
            type="primary"
            :loading="uploading"
            :disabled="uploading"
            data-testid="extension-install"
            @click="pickFile"
          >
            {{ t("codegen.extensionInstall") }}
          </el-button>
          <input
            ref="fileInput"
            type="file"
            accept=".zip"
            class="hidden"
            data-testid="extension-file-input"
            @change="onFileChange"
          />
        </template>
      </div>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="failure.detail"
        data-testid="extension-failure"
      >
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>

      <el-alert
        v-if="!canList"
        type="warning"
        :closable="false"
        show-icon
        :title="t('codegen.extensionListDenied')"
        data-testid="extension-denied"
      />

      <template v-else>
        <div class="flex items-baseline justify-between gap-2">
          <span class="font-medium">{{ t("codegen.extensionDir") }}</span>
          <span
            v-if="list?.dir"
            class="text-xs break-all text-(--el-text-color-secondary)"
            data-testid="extension-dir"
          >
            {{ list.dir }}
          </span>
        </div>

        <div data-testid="extension-problems">
          <div class="flex items-center gap-2 mb-1">
            <span class="font-medium">
              {{ t("codegen.extensionProblems") }}
            </span>
            <el-tag v-if="listProblems.length" size="small" type="warning">
              {{ listProblems.length }}
            </el-tag>
          </div>
          <div v-if="listProblems.length" class="flex flex-col gap-1">
            <el-alert
              v-for="(item, index) in listProblems"
              :key="`${item.code}-${index}`"
              type="warning"
              :closable="false"
              :title="`${item.code} ${item.message}`"
              :description="item.path || item.package || ''"
            />
          </div>
          <div
            v-else-if="list"
            class="text-xs text-(--el-text-color-secondary)"
            data-testid="extension-problems-empty"
          >
            {{ t("codegen.extensionNoProblems") }}
          </div>
        </div>

        <el-alert
          v-if="listError"
          type="error"
          :closable="false"
          show-icon
          :title="t('codegen.extensionLoadFailed')"
          data-testid="extension-load-error"
        >
          <div class="text-xs/5 break-all">{{ listError.detail }}</div>
          <div
            v-for="(item, index) in listError.problems"
            :key="index"
            class="text-xs/5 break-all"
          >
            {{ item.code }} {{ item.message }}
          </div>
        </el-alert>

        <div
          v-if="listLoading && !list"
          class="text-sm text-(--el-text-color-secondary)"
          data-testid="extension-loading"
        >
          {{ t("codegen.extensionLoading") }}
        </div>
        <div
          v-else-if="!listError && list && !extensions.length"
          class="text-sm text-(--el-text-color-secondary)"
          data-testid="extension-empty"
        >
          {{ t("codegen.extensionEmpty") }}
        </div>
        <ExtensionAdminTable
          v-else-if="extensions.length"
          :extensions="extensions"
          :can-remove="canRemove"
          :busy-key="rowBusyKey"
          @remove="onRemove"
        />
      </template>
    </div>
  </OverlayDrawer>
</template>
