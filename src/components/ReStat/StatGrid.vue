<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ReNormalCountTo } from "@/components/ReCountTo";
import type { StatItem } from "./types";

defineOptions({ name: "ReStatGrid" });

/**
 * 统计网格：等分网格统计卡（label + 值）。
 *
 * 不使用 el-statistic 的 default 插槽自定义内容——EP 2.14 的 ElStatistic
 * 只渲染 `value` prop 的格式化值，插槽内容会被整体丢弃（曾导致统计卡
 * 恒显示空/0 而数据实际已到达）。这里自绘与 el-statistic 一致的视觉
 * （title 小号 secondary + 等宽数字值），数值分支可开 `animate` 滚动。
 *
 * - `columns` 为 md 以上列数，`smColumns` 为 sm~md 列数，窄屏统一 2 列；
 * - `text` 分支用于空值占位 / 带单位文本，数值分支可开 `animate` 做数字滚动。
 */
const props = withDefaults(
  defineProps<{
    items: StatItem[];
    /** md 以上列数 */
    columns?: number;
    /** sm~md 列数 */
    smColumns?: number;
    /** 数值项启用数字滚动动画（text 分支不受影响） */
    animate?: boolean;
  }>(),
  {
    columns: 4,
    smColumns: 2,
    animate: false
  }
);

const { t } = useI18n();

const gridStyle = computed(() => ({
  "--re-stat-cols": String(props.columns),
  "--re-stat-cols-sm": String(props.smColumns)
}));
</script>

<template>
  <div class="re-stat-grid" :style="gridStyle">
    <p
      v-if="!items.length"
      class="text-sm text-(--el-text-color-secondary)"
      data-testid="stat-empty"
    >
      {{ t("reStat.empty") }}
    </p>
    <div
      v-for="item in items"
      :key="item.key"
      class="re-stat-grid__item"
      :data-testid="`stat-${item.key}`"
    >
      <div class="re-stat-grid__title">{{ item.label }}</div>
      <div class="re-stat-grid__value">
        <span v-if="item.text !== undefined">{{ item.text }}</span>
        <ReNormalCountTo
          v-else-if="animate && typeof item.value === 'number'"
          :duration="600"
          :endVal="item.value"
        />
        <span v-else>{{ item.value ?? "" }}</span>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
@use "@/style/tokens/breakpoints" as bp;

.re-stat-grid {
  @include bp.below("md") {
    grid-template-columns: repeat(var(--re-stat-cols-sm, 2), minmax(0, 1fr));
  }

  @include bp.below("sm") {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  display: grid;
  grid-template-columns: repeat(var(--re-stat-cols, 4), minmax(0, 1fr));
  gap: var(--space-3);
}

/* 视觉对齐 el-statistic：小号 secondary 标题 + 大号等宽数字 */
.re-stat-grid__title {
  font-size: var(--el-font-size-extra-small);
  line-height: var(--line-height-snug);
  color: var(--el-text-color-secondary);
}

.re-stat-grid__value {
  margin-top: var(--space-0-5);
  font-size: var(--el-font-size-extra-large);
  font-variant-numeric: tabular-nums;
  line-height: var(--line-height-snug);
  color: var(--el-text-color-primary);
}
</style>
