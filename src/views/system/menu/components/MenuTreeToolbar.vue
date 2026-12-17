<script lang="ts" setup>
import MenuToolbarLocate from "./MenuToolbarLocate.vue";
import MenuToolbarActions from "./MenuToolbarActions.vue";
import MenuBatchBar from "./MenuBatchBar.vue";
import type { MenuAuths, MenuRow } from "../utils/types";

/**
 * 菜单树工具栏：定位（搜索/类型/状态/展开层级）与操作（新增/权限码/导入导出/回收站/更多）分区。
 *
 * 旧实现把 6 类控件压成一行、把展开折叠与刷新塞进「更多」，定位与操作混杂；
 * 这里按「先定位后操作」分组，并对高频动作给出文字按钮（不再只有图标）。
 * 三块视图分别在 MenuToolbarLocate / MenuToolbarActions / MenuBatchBar，
 * 本组件只做筛选条件与动作事件的接线。
 */
defineOptions({ name: "MenuTreeToolbar" });

withDefaults(
  defineProps<{
    auth?: MenuAuths;
    stats?: {
      total: number;
      directory: number;
      menu: number;
      permission: number;
      inactive: number;
      /** 属于已停用模块的节点数（旧调用方可缺省） */
      moduleDisabled?: number;
    };
    selected?: MenuRow | null;
    matchCount?: number;
    multiMode?: boolean;
    checkedCount?: number;
    isExpandAll?: boolean;
  }>(),
  {
    auth: () => ({}),
    stats: () => ({
      total: 0,
      directory: 0,
      menu: 0,
      permission: 0,
      inactive: 0
    }),
    selected: null,
    matchCount: 0,
    multiMode: false,
    checkedCount: 0,
    isExpandAll: false
  }
);

const keyword = defineModel<string>("keyword", { default: "" });
const menuType = defineModel<"all" | number>("menuType", { default: "all" });
const status = defineModel<"all" | "active" | "inactive">("status", {
  default: "all"
});
const moduleStatus = defineModel<"all" | "disabled" | "normal">(
  "moduleStatus",
  { default: "all" }
);
const expandLevel = defineModel<1 | 2 | 3>("expandLevel", { default: 2 });
const checkStrictly = defineModel<boolean>("checkStrictly", { default: false });

const emit = defineEmits<{
  add: [];
  permissions: [];
  audit: [];
  refresh: [];
  reset: [];
  "toggle-all": [expand: boolean];
  "toggle-multi": [enabled: boolean];
  "select-all": [];
  "clear-selection": [];
  "batch-active": [isActive: boolean];
  "batch-delete": [];
  export: [];
  import: [];
}>();
</script>

<template>
  <div class="menu-toolbar">
    <MenuToolbarLocate
      v-model:keyword="keyword"
      v-model:menu-type="menuType"
      v-model:status="status"
      v-model:module-status="moduleStatus"
      v-model:expand-level="expandLevel"
      :match-count="matchCount"
      :stats="stats"
    />
    <MenuToolbarActions
      v-model:check-strictly="checkStrictly"
      :auth="auth"
      :is-expand-all="isExpandAll"
      :multi-mode="multiMode"
      :selected="selected"
      @add="emit('add')"
      @audit="emit('audit')"
      @export="emit('export')"
      @import="emit('import')"
      @permissions="emit('permissions')"
      @refresh="emit('refresh')"
      @reset="emit('reset')"
      @toggle-all="expand => emit('toggle-all', expand)"
      @toggle-multi="enabled => emit('toggle-multi', enabled)"
    />
  </div>

  <MenuBatchBar
    v-if="multiMode"
    :auth="auth"
    :checked-count="checkedCount"
    @batch-active="isActive => emit('batch-active', isActive)"
    @batch-delete="emit('batch-delete')"
    @clear-selection="emit('clear-selection')"
    @select-all="emit('select-all')"
    @toggle-multi="enabled => emit('toggle-multi', enabled)"
  />
</template>

<style lang="scss" scoped>
.menu-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3);
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
</style>
