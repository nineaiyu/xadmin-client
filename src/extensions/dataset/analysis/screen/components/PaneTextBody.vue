<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import { renderRichText } from "../utils/richText";

defineOptions({ name: "ScreenPaneTextBody" });

/**
 * 文本窗格内容（自 ScreenPane 按窗格类型抽出，行数门禁）。
 *
 * 富文本走 utils/richText 的白名单渲染（先转义再套标记），纯文本走插值分支；
 * 对齐与字号来自窗格载荷（缺省 24px）。
 */
const props = defineProps<{ pane: ScreenLayoutPane }>();

const { t } = useI18n();

const richHtml = computed(() =>
  props.pane.type === "text" &&
  props.pane.text_format === "rich" &&
  props.pane.text
    ? renderRichText(props.pane.text)
    : ""
);

const textStyle = computed(() => ({
  textAlign: props.pane.align ?? "left",
  fontSize: `${props.pane.size ?? 24}px`
}));
</script>

<template>
  <div class="screen-pane__text" :style="textStyle" data-testid="pane-text">
    <!-- 富文本：内容由 utils/richText 生成（先转义再套白名单），不接受外部 HTML -->
    <span v-if="richHtml" v-html="richHtml" />
    <template v-else>{{
      pane.text || t("dataScreen.textPlaceholder")
    }}</template>
  </div>
</template>

<style lang="scss" scoped>
/* 富文本渲染样式（受限标记 → 白名单 HTML）：v-html 注入的节点不带 scoped 属性，
   故共享 partial 里用 :deep() 穿透；随本组件一起编译 */
@use "@/style/screen-richtext";

.screen-pane__text {
  flex: 1;
  overflow: auto;
  font-weight: var(--font-weight-semibold);
  line-height: var(--line-height-normal);
  color: var(--screen-fg-bold);
  white-space: pre-wrap;
}
</style>
