<script lang="ts" setup>
import { cardRenderHeight } from "@/utils/cardHeight";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import { ChartCardAsync as ChartCard } from "@/extensions/dataset/dashboard/components/ChartCardAsync";

defineOptions({ name: "ScreenDisplayCarousel" });

/**
 * 投屏「仪表盘轮播」形态：当前看板的卡片按 `span` 落 12 列栅格。
 *
 * 卡片高度跟随卡片配置（与仪表盘页所见即所得），缺省档位见 utils/cardHeight。
 * 卡片组件句柄由外层收集（定时刷新与导出共用同一接口），故 `setCardRef` 以函数 prop 传入。
 */
defineProps<{
  /** 当前看板 pk：参与 key 与 ref 键，翻页时强制重建卡片 */
  dashboardPk?: string;
  cards: DashboardCard[];
  /** 大屏主题明暗（图表强制深 / 浅色，不随站点主题） */
  dark: boolean;
  /** 卡片句柄收集（`:ref` 回调，每个卡 id 一个） */
  setCardRef: (_cardId: string) => (_el: unknown) => void;
}>();
</script>

<template>
  <div class="screen-grid" data-testid="screen-grid">
    <section
      v-for="card in cards"
      :key="`${dashboardPk}-${card.id}`"
      class="screen-card"
      :data-card-id="card.id"
      :class="{
        'col-span-3': (card.span ?? 6) === 3,
        'col-span-6': (card.span ?? 6) === 6,
        'col-span-9': (card.span ?? 6) === 9,
        'col-span-12': (card.span ?? 6) === 12
      }"
    >
      <div class="screen-card__title">{{ card.title }}</div>
      <!-- 高度跟随卡片配置（与仪表盘页所见即所得），缺省档位见 utils/cardHeight -->
      <div
        class="screen-card__body"
        :class="{
          'screen-card__body--plain':
            card.chart_type === 'number' || card.chart_type === 'metric'
        }"
        :style="{ height: `${cardRenderHeight(card.height)}px` }"
      >
        <ChartCard
          :key="`${dashboardPk}-${card.id}`"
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
@use "@/style/screen-carousel";
</style>
