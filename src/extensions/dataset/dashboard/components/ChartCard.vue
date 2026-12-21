<script lang="ts" setup>
import { computed, nextTick, onMounted, ref, watch, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import ReSkeleton from "@/components/ReSkeleton";
import { useDark, useECharts, useResizeObserver } from "@pureadmin/utils";
import { usePageLoading } from "@/hooks/usePageLoading";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import { useChartCardData } from "../utils/useChartCardData";
import {
  chartCardOption,
  chartCardScheme,
  chartCardSnapshotValue
} from "../utils/chartCardOptions";
// 仅类型引用（不进包）：导出实现按需动态加载（保持首屏体积）
import type { EChartsLike, ExportedImage } from "@/utils/imageExport";

defineOptions({ name: "DashboardChartCard" });

const props = defineProps<{
  card: DashboardCard;
  /** 刷新信号：父组件自增令牌触发原位重拉（不销毁重建实例）；首拉仍走 onMounted */
  refreshToken?: number;
  /**
   * 静默刷新标记（与 refreshToken 同帧下发）：自动刷新 / 轮询置 true——重拉不闪骨架，
   * 与实时推送帧的免拉直渲同一观感；手动刷新（工具栏按钮）不置，保留加载反馈。
   */
  refreshSilent?: boolean;
  /**
   * 强制深色图表：深色主题大屏 / 投屏用，不跟随站点主题。
   * 站点为亮色时也按深色基线渲染，避免深色画布上出现白底黑字的图表。
   */
  forceDark?: boolean;
  /**
   * 强制浅色图表：浅色主题大屏用（站点可能为暗色，EP 变量取到的是深底浅字）。
   * 优先级 forceDark > forceLight > 跟随站点；配色走固定浅色基线。
   */
  forceLight?: boolean;
  /**
   * 图表可下钻：点击图形元素向上派发 drill 事件（携带点击维度值），由父级
   * 打开明细抽屉。默认关闭（大屏/投屏展示场景不接下钻）。
   */
  drillable?: boolean;
  /**
   * 卡片联动过滤（父级按数据集字段能力判定后下发）：非空时本次取数带
   * 请求级 filters（与数据集定义 filters 叠加，服务端 validate_filters 再校验）。
   * 刷新仍走 refreshToken 令牌，本组件不自行监听该 prop。
   */
  linkageFilter?: { field: string; value: unknown } | null;
}>();

const emit = defineEmits<{
  /** 点亮图形元素（drillable 时）：point 为点击的维度项；null = 全量 */
  drill: [point: { name: string; raw?: unknown } | null];
}>();

const { t } = useI18n();
const { isDark } = useDark();
const dark = computed(
  () => Boolean(props.forceDark) || (!props.forceLight && isDark.value)
);
const theme = computed(() => (dark.value ? "dark" : "light"));
/** 取色作用域：卡片自身（大屏根节点内联覆写的主色对后代可见） */
const rootRef = ref<HTMLElement>();
const colorScope = computed(() => rootRef.value ?? null);
/** 主题标记：站点明暗 + 页面级强制深 / 浅（配色与导出底色共用） */
const themeFlags = computed(() => ({
  dark: dark.value,
  forceDark: props.forceDark,
  forceLight: props.forceLight
}));

const chartRef = ref();
const { loading, runWithLoading } = usePageLoading();
/** 解构 resize：容器尺寸（卡片高度/宽度档位）变化后手动重算，window resize 监听不覆盖容器变化 */
const { setOptions, resize, getInstance } = useECharts(chartRef, {
  theme,
  renderer: "svg"
});

/**
 * 容器尺寸变化后重算图表：useECharts 默认只挂 window resize，侧边栏折叠 / 布局档位
 * 切换只改容器宽度（窗口尺寸不变），不重算会让图表沿用旧宽（右侧留白或被裁切）。
 * 数字/指标卡没有图表实例（图表容器 v-show=false）：跳过，避免懒初始化出 0 尺寸实例。
 */
useResizeObserver(rootRef as Ref<HTMLDivElement>, () => {
  if (props.card.chart_type === "number" || props.card.chart_type === "metric")
    return;
  resize();
});

/** 联动过滤载荷：请求级 filters（字段能力判定在父级，服务端 validate_filters 兜底） */
const activeFilters = computed(() =>
  props.linkageFilter
    ? [
        {
          field: props.linkageFilter.field,
          op: "exact" as const,
          value: props.linkageFilter.value
        }
      ]
    : undefined
);

/** 取数 / 渲染状态与入口（拆至 useChartCardData：竞态守卫 + 错误态 + 下钻接线） */
const {
  total,
  errorMsg,
  refreshingCount,
  loadData,
  applyData,
  bindDrillClick
} = useChartCardData({
  card: () => props.card,
  filters: () => activeFilters.value,
  buildOptions: result =>
    chartCardOption({
      card: props.card,
      result,
      theme: themeFlags.value,
      scope: colorScope.value
    }),
  resolveEl: () => chartRef.value as HTMLElement | undefined,
  resize,
  setOptions,
  getInstance: () => getInstance() as EChartsLike | null,
  theme,
  drillable: () => Boolean(props.drillable),
  emitDrill: point => emit("drill", point),
  runWithLoading
});

onMounted(async () => {
  await nextTick();
  await loadData();
});

// 卡片配置由父级不可变替换（拖拽/布局变化不重建对象）：浅比较即可，
// deep 会把布局拖动也当成数据变更，触发整盘图表重拉。
watch(
  () => props.card,
  () => loadData()
);

/**
 * 刷新信号：令牌变化即在原实例上重拉数据（手动刷新与自动刷新共用同一入口）。
 * 静默标记随令牌同帧下发：自动刷新 / 轮询不闪骨架，手动刷新保留加载反馈。
 */
watch(
  () => props.refreshToken,
  () => loadData(props.refreshSilent ? { silent: true } : undefined)
);

/** 编辑态切换后补挂下钻（编辑期间不派发，退出编辑时实例已在） */
watch(
  () => props.drillable,
  value => {
    if (value) bindDrillClick();
  }
);

/**
 * 图片导出：返回可下载图片（PNG 优先，转换失败回退 SVG）；
 * number / metric 卡（无 ECharts 实例）返回 null，由调用方改用快照文本。
 */
async function renderImage(options?: {
  backgroundColor?: string;
}): Promise<ExportedImage | null> {
  // 数字/指标卡没有 ECharts 实例：图表容器 v-show=false（0 尺寸），
  // getInstance() 会懒初始化出一个 0 尺寸实例并返回非空 dataURL → 空白 PNG
  if (props.card.chart_type === "number" || props.card.chart_type === "metric")
    return null;
  const { renderEchartsImage } = await import("@/utils/imageExport");
  return renderEchartsImage(getInstance() as EChartsLike | null, {
    pixelRatio: 2,
    // 透明底在深色面板/暗色主题下不可读：按当前配色方案取不透明底色；
    // 快照长图要叠在大屏画布上，调用方传 transparent 让图表与页面同底
    backgroundColor:
      options?.backgroundColor ??
      chartCardScheme(themeFlags.value, colorScope.value).exportBg
  });
}

/** 快照文本：数字 / 指标卡没有图表位图，取当前展示值（失败态展示错误文案）供长图绘制 */
function snapshotValue(): string {
  return chartCardSnapshotValue(errorMsg.value, total.value);
}

defineExpose({ loadData, applyData, renderImage, snapshotValue });
</script>

<template>
  <div
    ref="rootRef"
    class="relative size-full"
    :class="{
      'chart-card--force-dark': forceDark,
      'chart-card--force-light': forceLight && !forceDark
    }"
    :data-chart-theme="dark ? 'dark' : 'light'"
  >
    <div
      v-if="refreshingCount > 0"
      class="pointer-events-none absolute right-2 top-2 z-10 rounded border border-solid border-(--divider) bg-(--el-bg-color) px-2 py-1 text-xs text-(--el-text-color-secondary)"
      role="status"
      data-testid="chart-card-refreshing"
    >
      {{ t("dashboard.refreshing") }}
    </div>
    <div
      v-if="errorMsg"
      class="flex-c size-full flex-col gap-2 text-center"
      data-testid="chart-card-error"
    >
      <span class="text-xs text-(--el-color-danger)">{{ errorMsg }}</span>
      <el-button link type="primary" size="small" @click="loadData()">
        {{ t("dashboard.retry") }}
      </el-button>
    </div>
    <template v-else>
      <div
        v-show="card.chart_type === 'number' || card.chart_type === 'metric'"
        class="flex-c size-full"
      >
        <span class="text-3xl font-semibold">{{ total }}</span>
      </div>
      <div
        v-show="card.chart_type !== 'number' && card.chart_type !== 'metric'"
        ref="chartRef"
        class="size-full"
      />
      <!-- 加载骨架：以覆盖层呈现（内容保留在 DOM，保证 waitSized 能测到容器尺寸） -->
      <div
        v-if="loading"
        class="chart-card-skeleton absolute inset-0"
        data-testid="chart-card-skeleton"
      >
        <ReSkeleton
          :rows="2"
          :variant="
            card.chart_type === 'number' || card.chart_type === 'metric'
              ? 'text'
              : 'fill'
          "
        />
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
/* 覆盖层需不透明底色（挡住加载中的旧数据/零值），取 EP 卡片底色变量 */
.chart-card-skeleton {
  padding: var(--space-4);
  background: var(--el-card-bg-color, var(--el-bg-color-overlay));
}

/* 恒深色大屏：骨架同步走深色，避免加载瞬间在深色卡片上闪白 */
.chart-card--force-dark .chart-card-skeleton {
  --el-fill-color-light: rgb(255 255 255 / 8%);

  background: #0b1220;
}

/* 浅色主题大屏：站点可能是暗色，骨架不能跟着变深（浅色卡片上会闪黑块），
   取大屏浅色档令牌（深色主题下这两支令牌本就是深色，不会误用） */
.chart-card--force-light .chart-card-skeleton {
  --el-fill-color-light: var(--screen-surface-strong);

  background: var(--screen-canvas-top);
}
</style>
