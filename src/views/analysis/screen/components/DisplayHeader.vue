<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import type { ScreenTheme } from "../utils/screenTheme";
import DisplayThemePanel from "./DisplayThemePanel.vue";
import PauseIcon from "~icons/ep/video-pause";
import PlayIcon from "~icons/ep/video-play";
import FullscreenIcon from "~icons/ep/full-screen";
import DownloadIcon from "~icons/ep/download";
import CameraIcon from "~icons/ep/camera";
import PictureIcon from "~icons/ep/picture";
import BackIcon from "~icons/ep/back";

defineOptions({ name: "ScreenDisplayHeader" });

/**
 * 投屏页顶栏（标题 / 轮播页码 / 远程接管指示 / 主题 / 三种导出 / 暂停 / 全屏）。
 *
 * 只做展示与用户手势：数据刷新、导出执行与主题解析都在外层，本组件用事件回传。
 * 返回列表与全屏是自足动作（路由回退兜底、浏览器全屏 API），就地处理不回传。
 */
const props = defineProps<{
  screenName?: string;
  /** 轮播态：渲染「当前看板」副标题与页码；画布态没有「当前看板」概念 */
  carousel: boolean;
  dashboardName?: string;
  pageIndex: number;
  pageCount: number;
  /** 远程控制态：manual = 管理端接管（本机轮播已停） */
  controlMode: "auto" | "manual";
  clock: string;
  paused: boolean;
  theme: ScreenTheme;
  themeColor: string;
  themeOverridden: boolean;
  canSaveTheme: boolean;
  themeSaving: boolean;
  /** ZIP 导出进行中（逐卡渲染与快照共用同一 loading） */
  exporting: boolean;
  /** 页面长图导出进行中 */
  pageExporting: boolean;
}>();

const emit = defineEmits<{
  togglePause: [];
  exportScreen: [];
  exportSnapshot: [];
  exportPage: [];
  themeChange: [{ theme?: ScreenTheme; theme_color?: string }];
  themeReset: [];
  themeSave: [];
}>();

const { t } = useI18n();
const router = useRouter();

/** 返回大屏列表：直达打开（无站内历史）时兜底到列表页 */
const goBack = () => {
  if (window.history.state?.back) router.back();
  else router.push("/analysis/screen/index");
};

const toggleFullscreen = () => {
  if (document.fullscreenElement) {
    void document.exitFullscreen();
  } else {
    // 浏览器策略拒绝（非用户手势触发 / 已有全屏方等）是常态：静默吞掉，
    // 避免控制台 unhandled rejection；投屏页保持当前渲染即可
    void Promise.resolve(document.documentElement.requestFullscreen?.()).catch(
      () => undefined
    );
  }
};
</script>

<template>
  <header class="screen-header">
    <el-button
      size="small"
      :icon="BackIcon"
      :aria-label="t('dataScreen.backToList')"
      :title="t('dataScreen.backToList')"
      data-testid="screen-back"
      @click="goBack"
    />
    <div class="flex items-baseline gap-3">
      <!-- 标题内外层保留「大屏名 · 看板名」连读文本（用例按该文本定位），
           视觉层次由内层 span 的字号/透明度表达 -->
      <span class="screen-title">
        {{ props.screenName }}
        <!-- 画布态（栅格 / 自由）没有「当前看板」概念：副标题与页码仅轮播态渲染 -->
        <span v-if="props.carousel" class="screen-subtitle"
          >· {{ props.dashboardName }}</span
        >
      </span>
    </div>
    <span v-if="props.carousel" class="screen-page"
      >{{ props.pageIndex + 1 }} / {{ props.pageCount }}</span
    >
    <!-- 远程接管指示：manual 态停本地轮播，回到 auto 后指示消失 -->
    <el-tag
      v-if="props.controlMode === 'manual'"
      size="small"
      type="warning"
      effect="dark"
    >
      {{ t("dataScreen.remoteControlling") }}
    </el-tag>
    <div class="flex-1" />
    <span class="screen-clock">{{ props.clock }}</span>
    <DisplayThemePanel
      :theme="props.theme"
      :theme-color="props.themeColor"
      :overridden="props.themeOverridden"
      :can-save="props.canSaveTheme"
      :saving="props.themeSaving"
      @change="emit('themeChange', $event)"
      @reset="emit('themeReset')"
      @save="emit('themeSave')"
    />
    <el-button
      size="small"
      :icon="DownloadIcon"
      :loading="props.exporting"
      data-testid="screen-export"
      @click="emit('exportScreen')"
    >
      {{ t("dataScreen.exportScreen") }}
    </el-button>
    <el-button
      size="small"
      :icon="CameraIcon"
      :loading="props.exporting"
      data-testid="screen-export-snapshot"
      :title="t('dataScreen.exportSnapshotTip')"
      @click="emit('exportSnapshot')"
    >
      {{ t("dataScreen.exportSnapshot") }}
    </el-button>
    <el-button
      size="small"
      :icon="PictureIcon"
      :loading="props.pageExporting"
      data-testid="screen-export-page"
      :title="t('dataScreen.exportPageSnapshotTip')"
      @click="emit('exportPage')"
    >
      {{ t("dataScreen.exportPageSnapshot") }}
    </el-button>
    <el-button
      v-if="props.carousel"
      size="small"
      :icon="props.paused ? PlayIcon : PauseIcon"
      :aria-label="
        props.paused ? t('dataScreen.resume') : t('dataScreen.pause')
      "
      :title="props.paused ? t('dataScreen.resume') : t('dataScreen.pause')"
      data-testid="screen-pause"
      @click="emit('togglePause')"
    />
    <el-button
      size="small"
      :icon="FullscreenIcon"
      :aria-label="t('dataScreen.fullscreen')"
      :title="t('dataScreen.fullscreen')"
      data-testid="screen-fullscreen"
      @click="toggleFullscreen"
    />
  </header>
</template>

<style lang="scss" scoped>
/* 顶部工具条与卡片同一视觉语言：半透明玻璃 + 细分隔线 */
.screen-header {
  position: relative;
  display: flex;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-3-5) var(--space-6);
  margin-bottom: var(--space-1);
  background: var(--screen-surface);
  border-bottom: 1px solid var(--screen-border-subtle);
  backdrop-filter: blur(8px);
}

.screen-title {
  font-size: var(--font-size-xl);
  font-weight: var(--font-weight-semibold);
  letter-spacing: 0.02em;
}

/* 看板名：同层级内的次要信息（字号与透明度降一档） */
.screen-subtitle {
  font-size: var(--el-font-size-base);
  font-weight: var(--font-weight-normal);
  color: var(--screen-fg-subtle);
}

.screen-page {
  padding: 1px var(--space-2);
  font-size: var(--el-font-size-extra-small);
  color: var(--screen-fg-muted);
  background: var(--screen-surface-strong);
  border-radius: var(--radius-full);
}

.screen-clock {
  font-size: var(--font-size-lg);
  font-variant-numeric: tabular-nums;
  color: var(--screen-fg);
}
</style>
