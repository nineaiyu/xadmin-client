<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import type { ScreenItem } from "@/extensions/dataset/api/dataset/analysis";
import type {
  DashboardCard,
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import { useI18n } from "vue-i18n";
import { useScreenDisplay } from "./utils/useScreenDisplay";
import { useScreenExport } from "./utils/useScreenExport";
import { useScreenPageExport } from "./utils/useScreenPageExport";
import { useScreenLoader } from "./utils/useScreenLoader";
import { useScreenCards } from "./utils/useScreenCards";
import { useFreeStage } from "./utils/useFreeStage";
import { useDisplayTheme } from "./utils/useDisplayTheme";
import { visiblePanes } from "./utils/paneVisibility";
import { chartColorScheme, cssVarColor } from "@/utils/chartTheme";
import { canvasGridVars } from "./utils/layout";
import ScreenPane from "./components/ScreenPane.vue";
import DisplayHeader from "./components/DisplayHeader.vue";
import DisplayCarouselGrid from "./components/DisplayCarouselGrid.vue";
import ScreenFreeStage from "./components/ScreenFreeStage.vue";
import ReEmpty from "@/components/ReEmpty";

defineOptions({
  name: "DataScreenDisplay"
});

/**
 * 大屏投屏：三种形态共用一页——自由画布（自由载荷窗格非空）/ 栅格画布（`layout`
 * 非空）/ 仪表盘轮播（皆空，存量形态），判定与服务端同序。
 * 权限复用仪表盘可见性：对当前浏览者不可见的仪表盘与数据集自动跳过。
 * 图表渲染复用一期的 ChartCard（defineExpose loadData 供定时刷新）。
 *
 * 远程控制：连接 ws/screen/<pk> 接收管理端指令（切换/翻页/刷新/恢复轮播）；
 * manual 态停本地轮播并停在远程指定页，auto 态恢复轮播。控制帧按
 * 「服务端 dashboards 下标 → 本地可见列表」映射，跳过不可见仪表盘不会错位。
 */

const { t } = useI18n();

const screen = ref<ScreenItem | null>(null);
const dashboards = ref<DashboardItem[]>([]);
/** 可见数据集（服务端按浏览者过滤）：指标卡窗格按此口径过滤，与仪表盘窗格一致 */
const datasets = ref<DatasetItem[]>([]);

/**
 * 形态判定（与服务端同序）：自由画布（自由载荷窗格非空）> 栅格画布（`layout` 非空）
 * > 轮播。两种画布与轮播同一可见性口径：窗格引用的仪表盘 / 数据集对浏览者不可见时
 * 整格跳过（后端口径同 `can_view_screen` + 执行侧 fail-closed，前端只做展示层过滤）。
 */
const layoutPanes = computed(() =>
  visiblePanes(screen.value?.layout ?? [], dashboards.value, datasets.value)
);
const { freeLayout, freePanes, isFree } = useFreeStage({
  screen,
  dashboards,
  datasets
});
const isCanvas = computed(() => !isFree.value && layoutPanes.value.length > 0);
/** 画布态（栅格 / 自由）：无轮播页码与暂停控件，刷新与导出逐窗格 */
const isStage = computed(() => isFree.value || isCanvas.value);
const activePanes = computed(() =>
  isFree.value ? freePanes.value : layoutPanes.value
);
const paneCards = (pane: { dashboard?: string }) =>
  dashboards.value.find(item => item.pk === pane.dashboard)?.layout ?? [];
const paneTitle = (pane: { dashboard?: string }) =>
  dashboards.value.find(item => item.pk === pane.dashboard)?.name ?? "";

/** 轮播 / 数据刷新 / 时钟定时器 + 远程控制通道（实现见 utils/useScreenDisplay.ts）；
 *  句柄收集与数据帧应用见 utils/useScreenCards.ts（两处回调按调用期解析） */
const { pageIndex, paused, clock, controlMode, startTimers, startWs } =
  useScreenDisplay({
    screen,
    dashboards,
    refreshVisible: () => screenCards.refreshVisible(),
    applyScreenData: frame => screenCards.applyScreenData(frame)
  });

const currentDashboard = computed(
  () => dashboards.value[pageIndex.value] ?? null
);
const currentCards = computed<DashboardCard[]>(
  () => currentDashboard.value?.layout ?? []
);

/** 卡片/窗格句柄收集 + 数据帧应用 + 可见刷新（实现见 utils/useScreenCards.ts，行数门禁抽出） */
const screenCards = useScreenCards({ isStage, currentCards, currentDashboard });
const { cardRefs, setCardRef, paneRefs, setPaneRef } = screenCards;

/** 快照底色：取大屏根节点的画布令牌（氛围底渐变 + 玻璃卡片表面），与页面观感一致 */
const snapshotCanvasColors = () => {
  const root = themeRoot.value;
  const fallback = chartColorScheme(screenDark.value).exportBg;
  if (!root) return { background: fallback };
  const top = cssVarColor("--screen-canvas-top", fallback, root);
  return {
    background: top,
    bottom: cssVarColor("--screen-canvas", top, root),
    surface: cssVarColor("--screen-surface-raised", top, root)
  };
};

/** 导出当前屏：逐卡渲染图片并按 ZIP 打包（实现见 utils/useScreenExport.ts，行数门禁抽出） */
const { exporting, exportScreen, exportScreenSnapshot } = useScreenExport({
  isCanvas: isStage,
  currentCards,
  cardRefs,
  paneRefs,
  layoutPanes: activePanes,
  paneCards,
  screenTitle: () => String(screen.value?.name ?? ""),
  isDark: () => screenDark.value,
  canvasColors: snapshotCanvasColors
});

/** 页面截图的采样原点：轮播 / 栅格画布 / 自由画布各取自己的舞台根元素 */
const snapshotStageEl = () => {
  const root = themeRoot.value;
  if (!root) return null;
  if (isFree.value) {
    return root.querySelector<HTMLElement>(".free-board__canvas");
  }
  if (isCanvas.value) {
    return root.querySelector<HTMLElement>('[data-testid="screen-canvas"]');
  }
  return root.querySelector<HTMLElement>('[data-testid="screen-grid"]');
};

/** 页面截图：按窗格 / 卡片实际矩形还原页面布局（实现见 utils/useScreenPageExport.ts） */
const { exporting: pageExporting, exportScreenPage } = useScreenPageExport({
  isCanvas: () => isStage.value,
  currentCards: () => currentCards.value,
  cardRefs: () => cardRefs.value,
  paneRefs: () => paneRefs.value,
  layoutPanes: () => activePanes.value,
  stageEl: snapshotStageEl,
  screenTitle: () => String(screen.value?.name ?? ""),
  isDark: () => screenDark.value,
  canvasColors: snapshotCanvasColors
});

/**
 * 大屏主题（深色缺省 / 浅色 / 跟随站点）：根节点令牌与图表配色统一由此驱动。
 * 投屏端允许本机临时切换（不落库），创建者可在面板里「保存为默认」。
 */
const themeRoot = ref<HTMLElement>();
const {
  screenDark,
  theme: displayTheme,
  themeColor: displayThemeColor,
  overridden: themeOverridden,
  saving: themeSaving,
  canSave: canSaveTheme,
  onChange: onThemeChange,
  reset: resetTheme,
  save: saveThemeAsDefault
} = useDisplayTheme({ t, screen, root: themeRoot });

/** 详情装载（失败标记 + 重试入口，实现见 utils/useScreenLoader.ts，行数门禁抽出） */
const { loadFailed, loadScreen } = useScreenLoader({
  screen,
  dashboards,
  datasets,
  onLoaded: pk => {
    startTimers();
    startWs(pk);
  }
});

onMounted(loadScreen);
</script>

<template>
  <div
    ref="themeRoot"
    class="screen-root fixed inset-0 overflow-auto"
    :class="{
      'is-free': isFree,
      'screen-root--light': !screenDark,
      'text-(--el-color-white)': screenDark,
      'text-(--screen-fg)': !screenDark
    }"
    :data-screen-theme="screenDark ? 'dark' : 'light'"
  >
    <!-- 氛围底：径向光晕 + 纵向渐变（明暗由大屏主题决定，不随站点主题） -->
    <div class="screen-ambient" aria-hidden="true" />

    <!-- 顶栏：标题 / 页码 / 远程接管指示 / 主题 / 导出 / 暂停 / 全屏（实现见 DisplayHeader） -->
    <DisplayHeader
      :screen-name="screen?.name"
      :carousel="!isStage"
      :dashboard-name="currentDashboard?.name"
      :page-index="pageIndex"
      :page-count="dashboards.length"
      :control-mode="controlMode"
      :clock="clock"
      :paused="paused"
      :theme="displayTheme"
      :theme-color="displayThemeColor"
      :theme-overridden="themeOverridden"
      :can-save-theme="canSaveTheme"
      :theme-saving="themeSaving"
      :exporting="exporting"
      :page-exporting="pageExporting"
      @toggle-pause="paused = !paused"
      @export-screen="exportScreen"
      @export-snapshot="exportScreenSnapshot"
      @export-page="exportScreenPage"
      @theme-change="onThemeChange"
      @theme-reset="resetTheme"
      @theme-save="saveThemeAsDefault"
    />

    <ReEmpty
      v-if="loadFailed"
      :description="t('dataScreen.loadFailed')"
      icon="ep/warning"
    >
      <el-button size="small" type="primary" @click="loadScreen">
        {{ t("dataScreen.retry") }}
      </el-button>
    </ReEmpty>

    <ReEmpty
      v-else-if="!isStage && dashboards.length === 0"
      :description="t('dataScreen.noDashboards')"
      icon="ep/monitor"
    />

    <!-- 自由画布：按基准设计画幅固定尺寸渲染 + 整体等比缩放（contain 居中，letterbox
         用画布底色）；窗格渲染与栅格共用 ScreenPane，缩放只作用于展示不写回数据 -->
    <ScreenFreeStage
      v-if="isFree"
      :panes="freePanes"
      :design="freeLayout.design"
      :clock="clock"
      :pane-cards="paneCards"
      :pane-title="paneTitle"
      :set-pane-ref="setPaneRef"
    />

    <!-- 栅格画布：窗格绝对按 12 列栅格定位；栅格度量经 :style 绑定 layout.ts
         常量派生的 CSS 变量（与设计器同一份来源），保证所见即所得 -->
    <div
      v-else-if="isCanvas"
      class="screen-canvas"
      :style="canvasGridVars"
      data-testid="screen-canvas"
    >
      <ScreenPane
        v-for="pane in layoutPanes"
        :key="pane.pk"
        :ref="setPaneRef(pane.pk)"
        play-animation
        :pane="pane"
        :cards="paneCards(pane)"
        :clock="clock"
        :dashboard-name="paneTitle(pane)"
      />
    </div>

    <!-- 仪表盘轮播（存量形态）：卡片栅格与高度口径见 DisplayCarouselGrid -->
    <DisplayCarouselGrid
      v-else
      :dashboard-pk="currentDashboard?.pk"
      :cards="currentCards"
      :dark="screenDark"
      :set-card-ref="setCardRef"
    />
  </div>
</template>

<style lang="scss" scoped>
/* 大屏投屏页：明暗由大屏主题决定（深色缺省 / 浅色成对覆写），色值一律走 --screen-* 令牌 */
.screen-root {
  background: var(--screen-canvas);
}

/* 栅格画布：与设计器同一套几何变量（layout.ts），投屏才与编辑态所见即所得。
   此前该容器没有任何栅格样式，窗格会退化成整宽纵向堆叠。 */
.screen-canvas {
  position: relative;
  display: grid;
  grid-template-columns: repeat(var(--screen-grid-cols), minmax(0, 1fr));
  grid-auto-rows: var(--screen-row-height);
  gap: var(--screen-gap-y) var(--screen-gap-x);
  align-content: start;
  padding: var(--screen-canvas-padding);
  overflow: auto;
}

/* 自由画布：舞台按设计画幅固定尺寸后整体缩放，页面转为纵向弹性布局
   （避免 1:1 画幅把页面撑出滚动条），letterbox 由舞台组件用画布底色铺满 */
.screen-root.is-free {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.screen-ambient {
  position: fixed;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(
      1100px 520px at 18% -10%,
      var(--screen-glow-primary),
      transparent 62%
    ),
    radial-gradient(
      900px 480px at 100% 0%,
      var(--screen-glow-accent),
      transparent 58%
    ),
    linear-gradient(
      180deg,
      var(--screen-canvas-top) 0%,
      var(--screen-canvas) 100%
    );
}

/* 空态：插画与图标改取大屏前景色（不随站点主题的深浅） */
.screen-root :deep(.el-empty__description p) {
  color: var(--screen-fg-subtle);
}

.screen-root :deep(.re-empty-art) {
  --el-svg-monochrome-grey: var(--screen-fg-dense);
  --re-empty-sheet-bg: var(--screen-surface-strong);

  color: var(--screen-fg-dense);
}
</style>
