<script lang="ts" setup>
import type { optionsItem } from "../types";
import { transformI18n } from "@/plugins/i18n";
import { formatMenuPath } from "../menuSearchFilter";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import StarIcon from "~icons/ep/star";
import CloseIcon from "~icons/ep/close";

interface Props {
  item: optionsItem;
  active?: boolean;
}
const emit = defineEmits<{
  collectItem: [val: optionsItem];
  deleteItem: [val: optionsItem];
}>();
withDefaults(defineProps<Props>(), { active: false });

function handleCollect(item: optionsItem) {
  emit("collectItem", item);
}

function handleDelete(item: optionsItem) {
  emit("deleteItem", item);
}
</script>

<template>
  <component :is="useRenderIcon(item.meta?.icon ?? '')" />
  <div class="history-item-main">
    <span class="history-item-title">
      {{ transformI18n(item.meta?.title ?? "") }}
    </span>
    <span
      v-if="(item.meta?.menuPath?.length ?? 0) > 1"
      class="truncate text-xs"
      :class="active ? '' : 'text-fg-muted'"
      :title="formatMenuPath(item)"
    >
      {{ formatMenuPath(item) }}
    </span>
  </div>
  <IconifyIconOffline
    v-show="item.type === 'history'"
    :icon="StarIcon"
    class="size-4.5 mr-2 hover:opacity-70"
    @click.stop="handleCollect(item)"
  />
  <IconifyIconOffline
    :icon="CloseIcon"
    class="size-4.5 hover:opacity-70 cursor-pointer"
    @click.stop="handleDelete(item)"
  />
</template>

<style lang="scss" scoped>
.history-item-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  margin-left: var(--space-1);
}

.history-item-title {
  display: flex;
}
</style>
