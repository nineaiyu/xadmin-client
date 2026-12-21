<script lang="ts" setup>
import { computed } from "vue";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";

defineOptions({ name: "ScreenPaneClockBody" });

/**
 * 时钟窗格内容（自 ScreenPane 按窗格类型抽出，行数门禁）。
 *
 * 时间文本由父级统一按秒下发（多窗格共用一个定时器，不各自起 interval），
 * 首帧未就绪时给占位。字号来自窗格载荷（缺省 40px，比文本大一号）。
 */
const props = defineProps<{
  pane: ScreenLayoutPane;
  /** 父组件统一生成的时钟文本 */
  clock?: string;
}>();

const clockStyle = computed(() => ({
  fontSize: `${props.pane.size ?? 40}px`
}));
</script>

<template>
  <div class="screen-pane__clock" :style="clockStyle" data-testid="pane-clock">
    {{ clock || "--:--:--" }}
  </div>
</template>

<style lang="scss" scoped>
.screen-pane__clock {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  font-variant-numeric: tabular-nums;
  color: var(--screen-fg-bold);
}
</style>
