<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import { paletteOptionId } from "../paletteA11y";
import { globalItemMeta } from "../commandPaletteNav";
import type { GlobalSearchGroup } from "@/api/system/search";

defineOptions({
  name: "SearchGlobalResults"
});

const { t } = useI18n();

defineProps<{
  /** 全局搜索分组命中（仅渲染有命中的分组，空数组由父级判空） */
  groups: GlobalSearchGroup[];
  /** 当前导航选中的全局命中键（global:<组>:<pk>），与父级唯一导航指针对齐 */
  activeKey: string;
}>();

const emit = defineEmits<{
  /** 点击命中：交给父级按其分组路由与承接字段跳转 */
  select: [group: GlobalSearchGroup];
}>();
</script>

<template>
  <div>
    <div class="px-5 py-1.5 text-xs text-fg-muted">
      {{ t("search.globalResult") }}
    </div>
    <div v-for="group in groups" :key="group.key">
      <div class="flex-bc px-5 py-1 text-xs text-fg-muted">
        <span>{{ group.label }}</span>
        <span>{{ group.total }}</span>
      </div>
      <div
        v-for="item in group.items"
        :id="paletteOptionId(`global:${group.key}:${item.pk}`)"
        :key="item.pk"
        class="mx-2.5 my-0.5 flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fill-muted"
        :class="{
          'bg-fill-muted': activeKey === `global:${group.key}:${item.pk}`
        }"
        role="option"
        :aria-selected="activeKey === `global:${group.key}:${item.pk}`"
        :data-testid="`global-search-item-${group.key}`"
        @click="emit('select', group)"
      >
        <span class="truncate text-fg">
          {{ item.text }}
        </span>
        <span
          v-if="globalItemMeta(item)"
          class="truncate text-xs text-fg-muted"
        >
          {{ globalItemMeta(item) }}
        </span>
      </div>
    </div>
  </div>
</template>
