<script setup lang="ts">
import { computed } from "vue";
import { getShellSlotContributions } from "@/sdk/plugin/extensionRegistry";
import type { ExtensionSlotProps } from "../types";

/**
 * 宿主扩展槽位：渲染某槽位已注册扩展的 `shellSlots` 贡献（按 `order` 升序）。
 *
 * 查询 API 读取注册表的 `shallowRef`，computed 自动建立响应式依赖——扩展在
 * 组件挂载后注册 / 重置时槽位内容自动更新。模板以 `v-for` 为根：无贡献时渲染
 * 空 Fragment（无元素 / 文本 / 注释占位），有贡献时各贡献平铺直出、不额外包裹。
 * 何时用：宿主壳层预留的扩展注入点；何时不用：普通固定布局内容直接写组件。
 */
defineOptions({ name: "ExtensionSlot" });

const props = defineProps<ExtensionSlotProps>();

const contributions = computed(() => getShellSlotContributions(props.name));
</script>

<template>
  <component
    :is="item.component"
    v-for="(item, index) in contributions"
    :key="`${item.slot}:${index}`"
  />
</template>
