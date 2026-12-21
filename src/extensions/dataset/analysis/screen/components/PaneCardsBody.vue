<script lang="ts" setup>
import { cardRenderHeight } from "@/utils/cardHeight";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import { ChartCardAsync as ChartCard } from "@/extensions/dataset/dashboard/components/ChartCardAsync";

defineOptions({ name: "ScreenPaneCardsBody" });

/**
 * 仪表盘 / 指标窗格内容：内嵌卡片的 12 列栅格（自 ScreenPane 按窗格类型抽出，行数门禁）。
 *
 * 高度跟随卡片配置（与仪表盘页所见即所得），缺省档位见 utils/cardHeight；
 * 图表配色随大屏主题（`dark` 由根节点注入后传入，不受站点主题污染）；
 * `setCardRef` 是卡片句柄收集入口（刷新 / 数据帧注入 / 导出共用同一接口）。
 */
defineProps<{
  cards: DashboardCard[];
  /** 大屏生效明暗 */
  dark: boolean;
  setCardRef: (_cardId: string) => (_el: unknown) => void;
}>();
</script>

<template>
  <div class="screen-pane__grid">
    <section
      v-for="card in cards"
      :key="card.id"
      class="screen-card"
      :data-card-id="card.id"
      :class="{
        'col-span-3': (card.span ?? 6) === 3,
        'col-span-6': (card.span ?? 6) === 6,
        'col-span-9': (card.span ?? 6) === 9,
        'col-span-12': (card.span ?? 6) === 12
      }"
    >
      <div v-if="card.title" class="screen-card__title">
        {{ card.title }}
      </div>
      <div
        class="screen-card__body"
        :class="{
          'screen-card__body--plain':
            card.chart_type === 'number' || card.chart_type === 'metric'
        }"
        :style="{ height: `${cardRenderHeight(card.height)}px` }"
      >
        <ChartCard
          :ref="setCardRef(card.id)"
          :card="card"
          :force-dark="dark"
          :force-light="!dark"
        />
      </div>
    </section>
  </div>
</template>

<style lang="scss" scoped>
.screen-pane__grid {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: var(--space-3);
  align-content: start;
}

.screen-card {
  position: relative;
  padding: var(--space-2-5) var(--space-3) var(--space-3);
  background: var(--screen-surface-raised);
  border: 1px solid var(--screen-border);
  border-radius: var(--radius-xl);
}

.screen-card__title {
  margin-bottom: var(--space-2);
  font-size: var(--el-font-size-extra-small);
  color: var(--screen-fg-dense);
}

/* 图表直接浮在窗格表面上（不铺站点主题底色作「画框」）：图表配色由大屏主题
   决定（深色 → force-dark，浅色 → force-light），站点明暗不参与 */
.screen-card__body {
  overflow: hidden;
  color: var(--screen-fg-strong);
  background: transparent;
  border-radius: var(--radius-lg);

  &--plain {
    color: var(--screen-fg-bold);
    background: transparent;
    border-radius: 0;
  }
}
</style>
