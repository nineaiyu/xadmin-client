<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import OverlayDrawer from "@/components/overlay/OverlayDrawer.vue";
import { drawerSize } from "@/components/overlay/size";
import { hasAuth } from "@/router/utils";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketPluginDetail,
  MarketPluginVersion,
  PluginMarketProblem
} from "@/api/system/pluginMarket";
import MarketInstallConfirm from "./MarketInstallConfirm.vue";
import MarketReviewPanel from "./MarketReviewPanel.vue";
import MarketVersionPanel from "./MarketVersionPanel.vue";
import {
  detailInstalledState,
  initialOf,
  invokeMarket,
  permissionDiff,
  pickDefaultVersion
} from "../utils/market";

/** 插件详情抽屉：基础信息、版本 / 权限、安装升级确认与用户评价 */
defineOptions({ name: "MarketDetailDrawer" });

const props = defineProps<{
  packageId: string;
  sourceId?: number | null;
}>();

const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{
  updated: [];
}>();

const { t } = useI18n();

const detail = ref<MarketPluginDetail | null>(null);
const loading = ref(false);
const loadError = ref("");
const loadProblems = ref<PluginMarketProblem[]>([]);
const selectedVersion = ref("");
const confirmVisible = ref(false);
const confirmMode = ref<"install" | "upgrade">("install");
let disposed = false;

// 权限点显式消费：无权用户不渲染对应入口（避免点击后才 403）
const canInstall = hasAuth("install:PluginMarket");
const canUpgrade = hasAuth("upgrade:PluginMarket");
const canReview = hasAuth("review:PluginMarket");

const versions = computed(() => detail.value?.versions ?? []);
const selectedVersionItem = computed<MarketPluginVersion | null>(() => {
  const rows = versions.value;
  return (
    rows.find(item => item.version === selectedVersion.value) ??
    pickDefaultVersion(rows)
  );
});
const permissionState = computed(() =>
  permissionDiff(
    selectedVersionItem.value?.permissions,
    detail.value?.installed?.granted_permissions ?? []
  )
);
const installedState = computed(() =>
  detail.value ? detailInstalledState(detail.value) : "none"
);
const isBuiltin = computed(() => detail.value?.origin === "builtin");
const noCompatible = computed(
  () =>
    !isBuiltin.value &&
    versions.value.length > 0 &&
    !versions.value.some(version => version.compatible)
);
const showInstallButton = computed(
  () => !isBuiltin.value && !detail.value?.installed && canInstall
);
const showUpgradeButton = computed(
  () => !isBuiltin.value && Boolean(detail.value?.installed) && canUpgrade
);
const installDisabled = computed(() => !selectedVersionItem.value?.compatible);
const upgradeDisabled = computed(
  () =>
    !selectedVersionItem.value?.compatible ||
    selectedVersionItem.value?.version === detail.value?.installed?.version
);

function sourceLabel(): string {
  if (!detail.value) return "";
  return (
    detail.value.source_name ||
    detail.value.source_type ||
    t("pluginMarket.unknownSource")
  );
}

async function loadDetail() {
  if (!props.packageId) return;
  const packageId = props.packageId;
  if (detail.value && detail.value.id !== packageId) {
    detail.value = null;
    selectedVersion.value = "";
  }
  loading.value = true;
  loadError.value = "";
  loadProblems.value = [];
  const params = props.sourceId != null ? { source_id: props.sourceId } : {};
  const outcome = await invokeMarket(
    () => pluginMarketApi.detail(packageId, params),
    t("pluginMarket.detailLoadFailed")
  );
  if (disposed || packageId !== props.packageId) return;
  loading.value = false;
  if (!outcome.ok) {
    loadError.value = outcome.detail;
    loadProblems.value = outcome.problems;
    return;
  }
  detail.value = outcome.data;
  selectedVersion.value =
    pickDefaultVersion(outcome.data.versions ?? [])?.version ?? "";
}

function openConfirm(mode: "install" | "upgrade") {
  if (!selectedVersionItem.value?.compatible) return;
  confirmMode.value = mode;
  confirmVisible.value = true;
}

async function onInstalled() {
  await loadDetail();
  emit("updated");
}

async function onReviewSubmitted() {
  await loadDetail();
}

watch(
  () => [visible.value, props.packageId, props.sourceId] as const,
  () => {
    if (visible.value && props.packageId) void loadDetail();
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  disposed = true;
  loading.value = false;
});
</script>

<template>
  <OverlayDrawer
    v-model="visible"
    data-testid="market-detail-drawer"
    :title="detail?.name || t('pluginMarket.detailTitle')"
    :size="drawerSize('lg')"
  >
    <div class="flex flex-col gap-4" data-testid="market-detail-panel">
      <div
        v-if="loading && !detail"
        class="text-sm text-fg-muted"
        data-testid="market-detail-loading"
      >
        {{ t("pluginMarket.detailLoading") }}
      </div>

      <el-alert
        v-if="loadError"
        type="error"
        :closable="false"
        show-icon
        :title="t('pluginMarket.detailLoadFailed')"
        data-testid="market-detail-error"
      >
        <div class="text-xs/5 break-all">{{ loadError }}</div>
        <div
          v-for="(item, index) in loadProblems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
        <el-button link type="primary" size="small" @click="loadDetail">
          {{ t("pluginMarket.retry") }}
        </el-button>
      </el-alert>

      <template v-if="detail">
        <div class="flex items-start gap-3">
          <el-avatar :size="56" :src="detail.icon || undefined">
            {{ initialOf(detail.name || detail.id) }}
          </el-avatar>
          <div class="min-w-0 flex-1 flex flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-base font-semibold">
                {{ detail.name || detail.id }}
              </span>
              <el-tag
                v-if="installedState === 'updatable'"
                size="small"
                type="warning"
              >
                {{ t("pluginMarket.badgeUpdatable") }}
              </el-tag>
              <el-tag
                v-else-if="installedState === 'installed'"
                size="small"
                type="success"
              >
                {{ t("pluginMarket.badgeInstalled") }}
              </el-tag>
              <el-tag
                v-else-if="installedState === 'builtin'"
                size="small"
                type="info"
              >
                {{ t("pluginMarket.badgeBuiltin") }}
              </el-tag>
            </div>
            <p class="text-sm text-fg-muted">{{ detail.summary }}</p>
            <div class="flex flex-wrap gap-1">
              <el-tag
                v-for="category in detail.categories"
                :key="`cat-${category}`"
                size="small"
              >
                {{ category }}
              </el-tag>
              <el-tag
                v-for="tag in detail.tags"
                :key="`tag-${tag}`"
                size="small"
                type="info"
              >
                {{ tag }}
              </el-tag>
            </div>
          </div>
        </div>

        <div
          v-if="detail.installed"
          class="flex flex-wrap items-center gap-2"
          data-testid="market-detail-installed"
        >
          <el-tag
            size="small"
            :type="detail.installed.enabled ? 'success' : 'info'"
          >
            {{
              detail.installed.enabled
                ? t("pluginMarket.installedEnabled")
                : t("pluginMarket.installedDisabled")
            }}
          </el-tag>
          <span class="text-sm text-fg-muted">
            {{
              t("pluginMarket.installedSummary", {
                version: detail.installed.version
              })
            }}
          </span>
        </div>

        <div class="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
          <div class="flex gap-1">
            <span class="text-fg-muted">{{ t("pluginMarket.pluginId") }}</span>
            <span class="break-all">{{ detail.id }}</span>
          </div>
          <div class="flex gap-1">
            <span class="text-fg-muted">{{
              t("pluginMarket.sourceLabel")
            }}</span>
            <span class="break-all">{{ sourceLabel() }}</span>
          </div>
          <div class="flex gap-1">
            <span class="text-fg-muted">{{ t("pluginMarket.author") }}</span>
            <span>{{ detail.author || "-" }}</span>
          </div>
          <div class="flex gap-1">
            <span class="text-fg-muted">{{ t("pluginMarket.license") }}</span>
            <span>{{ detail.license || "-" }}</span>
          </div>
          <div class="flex gap-1">
            <span class="text-fg-muted">
              {{ t("pluginMarket.latestVersion") }}
            </span>
            <span>{{ detail.latest_version || "-" }}</span>
          </div>
          <div class="flex gap-1">
            <span class="text-fg-muted">{{ t("pluginMarket.rating") }}</span>
            <span v-if="detail.reviews.average != null">
              {{ detail.reviews.average.toFixed(1) }}
              ({{
                t("pluginMarket.ratingCount", { count: detail.reviews.count })
              }})
            </span>
            <span v-else>{{ t("pluginMarket.noRating") }}</span>
          </div>
          <div v-if="detail.homepage" class="flex gap-1">
            <span class="text-fg-muted">{{ t("pluginMarket.homepage") }}</span>
            <el-link
              type="primary"
              :href="detail.homepage"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ detail.homepage }}
            </el-link>
          </div>
          <div v-if="detail.repository" class="flex gap-1">
            <span class="text-fg-muted">
              {{ t("pluginMarket.repository") }}
            </span>
            <el-link
              type="primary"
              :href="detail.repository"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ detail.repository }}
            </el-link>
          </div>
        </div>

        <div v-if="detail.description" class="flex flex-col gap-1">
          <span class="font-medium">
            {{ t("pluginMarket.descriptionLabel") }}
          </span>
          <p class="text-sm whitespace-pre-wrap wrap-break-word">
            {{ detail.description }}
          </p>
        </div>

        <div
          v-if="detail.problems.length"
          class="flex flex-col gap-1"
          data-testid="market-detail-problems"
        >
          <span class="font-medium">
            {{ t("pluginMarket.detailProblems") }}
          </span>
          <el-alert
            v-for="(item, index) in detail.problems"
            :key="`${item.code}-${index}`"
            type="warning"
            :closable="false"
            :title="`${item.code} ${item.message}`"
            :description="item.path || item.package || ''"
          />
        </div>

        <MarketVersionPanel
          v-model="selectedVersion"
          :versions="versions"
          :selected="selectedVersionItem"
          :permission-state="permissionState"
        />

        <div class="flex flex-wrap items-center gap-2">
          <el-alert
            v-if="isBuiltin"
            class="w-full"
            type="info"
            :closable="false"
            show-icon
            :title="t('pluginMarket.builtinNotInstallable')"
            data-testid="market-detail-builtin"
          />
          <template v-else>
            <el-alert
              v-if="noCompatible"
              class="w-full"
              type="warning"
              :closable="false"
              show-icon
              :title="t('pluginMarket.noCompatibleVersion')"
              data-testid="market-detail-no-compatible"
            />
            <el-button
              v-if="showInstallButton"
              type="primary"
              :disabled="installDisabled"
              data-testid="market-detail-install"
              @click="openConfirm('install')"
            >
              {{ t("pluginMarket.install") }}
            </el-button>
            <el-button
              v-if="showUpgradeButton"
              type="primary"
              :disabled="upgradeDisabled"
              data-testid="market-detail-upgrade"
              @click="openConfirm('upgrade')"
            >
              {{ t("pluginMarket.upgrade") }}
            </el-button>
          </template>
        </div>

        <MarketInstallConfirm
          v-if="selectedVersionItem"
          v-model="confirmVisible"
          :mode="confirmMode"
          :detail="detail"
          :version="selectedVersionItem"
          @installed="onInstalled"
        />

        <MarketReviewPanel
          :package-id="detail.id"
          :reviews="detail.reviews"
          :can-review="canReview"
          @submitted="onReviewSubmitted"
        />
      </template>
    </div>
  </OverlayDrawer>
</template>
