<script lang="ts" setup>
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import { dialogSize } from "@/components/overlay/size";
import { message } from "@/utils/message";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketInstallResult,
  MarketPluginDetail,
  MarketPluginVersion
} from "@/api/system/pluginMarket";
import {
  invokeMarket,
  permissionDiff,
  type MarketFailure
} from "../utils/market";

/**
 * 在线安装 / 升级确认：展示目标版本、权限清单、信任提示与安装选项，
 * 确认后调用市场安装 / 升级接口，失败内联展示 detail 与 problems。
 */
defineOptions({ name: "MarketInstallConfirm" });

const props = defineProps<{
  mode: "install" | "upgrade";
  detail: MarketPluginDetail;
  version: MarketPluginVersion;
}>();

const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{
  installed: [result: MarketInstallResult, mode: "install" | "upgrade"];
}>();

const { t } = useI18n();

const enable = ref(false);
const force = ref(false);
const submitting = ref(false);
const failure = ref<MarketFailure | null>(null);
let disposed = false;

const isInstall = computed(() => props.mode === "install");
const title = computed(() =>
  isInstall.value
    ? t("pluginMarket.installConfirmTitle")
    : t("pluginMarket.upgradeConfirmTitle")
);
const permissions = computed(() =>
  permissionDiff(
    props.version.permissions,
    props.detail.installed?.granted_permissions ?? []
  )
);
const canSubmit = computed(() => props.version.compatible && !submitting.value);

function onClose() {
  if (submitting.value) return;
  visible.value = false;
}

async function onConfirm() {
  if (!canSubmit.value) return;
  failure.value = null;
  if (props.detail.source_id == null) {
    const detail = t("pluginMarket.detailMissingSource");
    failure.value = { detail, problems: [] };
    message(detail, { type: "error" });
    return;
  }
  submitting.value = true;
  const sourceId = props.detail.source_id;
  const base = {
    source_id: sourceId,
    package_id: props.detail.id,
    version: props.version.version
  };
  const outcome =
    props.mode === "upgrade"
      ? await invokeMarket(
          () => pluginMarketApi.upgrade(base),
          t("pluginMarket.upgradeFailed")
        )
      : await invokeMarket(
          () =>
            pluginMarketApi.install({
              ...base,
              enable: enable.value,
              force: force.value
            }),
          t("pluginMarket.installFailed")
        );
  if (disposed) return;
  submitting.value = false;
  if (!outcome.ok) {
    failure.value = { detail: outcome.detail, problems: outcome.problems };
    message(outcome.detail, { type: "error" });
    return;
  }
  const id = outcome.data.package_id || outcome.data.id || props.detail.id;
  const version = outcome.data.version || props.version.version;
  message(
    props.mode === "upgrade"
      ? t("pluginMarket.upgradeOk", { id, version })
      : t("pluginMarket.installOk", { id, version }),
    { type: "success" }
  );
  emit("installed", outcome.data, props.mode);
  visible.value = false;
}

onBeforeUnmount(() => {
  disposed = true;
  submitting.value = false;
});
</script>

<template>
  <OverlayDialog
    v-model="visible"
    :title="title"
    :width="dialogSize('md')"
    append-to-body
    :close-on-click-modal="false"
    data-testid="market-install-confirm"
  >
    <div class="flex flex-col gap-3" data-testid="market-install-confirm-body">
      <div class="font-medium break-all">
        {{ detail.name || detail.id }}
      </div>
      <el-alert
        v-if="!version.compatible"
        type="error"
        :closable="false"
        show-icon
        :title="t('pluginMarket.confirmIncompatible')"
        data-testid="market-install-incompatible"
      />
      <div class="grid grid-cols-1 gap-2 text-sm">
        <div class="flex items-center gap-2">
          <span class="text-fg-muted">
            {{
              isInstall
                ? t("pluginMarket.confirmVersion")
                : t("pluginMarket.confirmUpgradeVersion")
            }}
          </span>
          <el-tag size="small" type="primary">{{ version.version }}</el-tag>
        </div>
        <div
          v-if="detail.installed"
          class="flex items-center gap-2"
          data-testid="market-install-current"
        >
          <span class="text-fg-muted">
            {{ t("pluginMarket.confirmCurrentVersion") }}
          </span>
          <el-tag size="small" type="info">
            {{ detail.installed.version }}
          </el-tag>
        </div>
      </div>

      <div class="flex flex-col gap-1">
        <span class="text-sm font-medium">
          {{ t("pluginMarket.confirmPermissions") }}
        </span>
        <div
          v-if="!permissions.all.length"
          class="text-xs text-fg-muted"
          data-testid="market-install-no-permissions"
        >
          {{ t("pluginMarket.confirmNoPermissions") }}
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <el-tag
            v-for="item in permissions.all"
            :key="item"
            size="small"
            :type="permissions.granted.includes(item) ? 'success' : 'warning'"
            :data-testid="`market-install-permission-${item}`"
          >
            {{ item }}
            {{
              permissions.granted.includes(item)
                ? t("pluginMarket.permissionGranted")
                : t("pluginMarket.permissionPending")
            }}
          </el-tag>
        </div>
        <div
          v-if="permissions.missing.length"
          class="text-xs text-fg-muted"
          data-testid="market-install-grant-hint"
        >
          {{ t("pluginMarket.confirmGrantHint") }}
        </div>
      </div>

      <el-alert
        type="info"
        :closable="false"
        show-icon
        :title="t('pluginMarket.confirmTrustTitle')"
        :description="t('pluginMarket.confirmTrustDesc')"
        data-testid="market-install-trust"
      />

      <div v-if="isInstall" class="flex flex-col gap-1">
        <el-checkbox
          v-model="enable"
          size="small"
          data-testid="market-install-enable"
        >
          {{ t("pluginMarket.confirmEnable") }}
        </el-checkbox>
        <el-checkbox
          v-model="force"
          size="small"
          data-testid="market-install-force"
        >
          {{ t("pluginMarket.confirmForce") }}
        </el-checkbox>
      </div>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="failure.detail"
        data-testid="market-install-failure"
      >
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>
    </div>
    <template #footer>
      <el-button
        :disabled="submitting"
        data-testid="market-install-cancel"
        @click="onClose"
      >
        {{ t("pluginMarket.confirmCancel") }}
      </el-button>
      <el-button
        type="primary"
        :loading="submitting"
        :disabled="!canSubmit"
        data-testid="market-install-submit"
        @click="onConfirm"
      >
        {{
          isInstall
            ? t("pluginMarket.confirmInstall")
            : t("pluginMarket.confirmUpgrade")
        }}
      </el-button>
    </template>
  </OverlayDialog>
</template>
