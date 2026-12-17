<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import ReStateContainer from "@/components/ReStateContainer";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { useMenu } from "./utils/hook";
import { displayTitle } from "./utils/useMenuFilter";
import { useTreeHeight } from "./utils/useTreeHeight";
import MenuTreeToolbar from "./components/MenuTreeToolbar.vue";
import MenuTreeRow from "./components/MenuTreeRow.vue";
import MenuContextMenu from "./components/MenuContextMenu.vue";

/**
 * 菜单管理：全宽菜单树 + 抽屉编辑。
 *
 * 布局取舍：树是菜单配置的主心智（层级 + 顺序 + 三形态），因此把整页宽度给它，
 * 编辑搬到右侧抽屉（旧实现右侧常驻表单占 46% 宽、保存按钮在折叠线下）。
 * 操作入口三层：工具栏（新增/权限码/导入导出/回收站/更多）、行内 hover
 * （启停/加子级/编辑/更多）、右键菜单（与行内下拉同一份动作清单）。
 */

defineOptions({
  name: "SystemMenu"
});

const { t } = useI18n();
const router = useRouter();

const {
  auth,
  rootRef,
  treeRef,
  loading,
  loadError,
  stats,
  moduleTrim,
  renderedTree,
  currentRow,
  filter,
  visibleTree,
  matchCount,
  filterActive,
  checkStrictly,
  isExpandAll,
  busyPks,
  multiMode,
  checkedCount,
  contextMenu,
  contextActions,
  defaultProps,
  allowDrop,
  handleDrop,
  handleCheck,
  nodeClick,
  onRowAction,
  onRowContextMenu,
  closeContextMenu,
  toggleRowActive,
  onAdd,
  onGeneratePermissions,
  onPermissionAudit,
  onExport,
  onImport,
  onRefresh,
  onResetFilter,
  onToggleAll,
  onBatchActive,
  onBatchDelete,
  onSelectAll,
  onClearSelection,
  toggleMultiMode
} = useMenu();

const { height } = useTreeHeight(rootRef, ".menu-page__scroll");

const emptyText = computed(() =>
  filterActive.value && matchCount.value === 0
    ? t("systemMenu.empty.noMatch")
    : t("systemMenu.empty.noData")
);

/** 已停用模块横幅：列出模块名并引导前往模块管理 */
const disabledModuleNames = computed(() =>
  moduleTrim.value.disabledModules.map(item => item.label).join(", ")
);
const moduleTrimBanner = computed(() => {
  const parts: string[] = [];
  if (moduleTrim.value.disabledModules.length) {
    parts.push(
      t("systemMenu.moduleTrim.bannerTitle", {
        count: moduleTrim.value.disabledModules.length,
        modules: disabledModuleNames.value
      })
    );
  }
  if (moduleTrim.value.pending) {
    parts.push(t("systemMenu.moduleTrim.bannerPending"));
  }
  return parts.join(" ");
});
const goModuleManager = () => {
  void router.push("/system/module/index");
};
</script>

<template>
  <div ref="rootRef" class="menu-page">
    <div class="menu-page__panel">
      <menu-tree-toolbar
        v-model:keyword="filter.keyword"
        v-model:menu-type="filter.menuType"
        v-model:status="filter.status"
        v-model:module-status="filter.moduleStatus"
        v-model:expand-level="filter.expandLevel"
        v-model:check-strictly="checkStrictly"
        :auth="auth"
        :checked-count="checkedCount"
        :is-expand-all="isExpandAll"
        :match-count="filterActive ? matchCount : 0"
        :multi-mode="multiMode"
        :selected="currentRow"
        :stats="stats"
        @add="onAdd"
        @audit="onPermissionAudit"
        @batch-active="onBatchActive"
        @batch-delete="onBatchDelete"
        @clear-selection="onClearSelection"
        @export="onExport"
        @import="onImport"
        @permissions="onGeneratePermissions"
        @refresh="onRefresh"
        @reset="onResetFilter"
        @select-all="onSelectAll"
        @toggle-all="onToggleAll"
        @toggle-multi="toggleMultiMode"
      />

      <el-alert
        v-if="moduleTrimBanner"
        class="menu-page__banner"
        type="warning"
        :closable="false"
        show-icon
        data-testid="menu-module-trim-banner"
      >
        <template #title>
          <span class="flex flex-wrap items-center gap-2">
            <span>{{ moduleTrimBanner }}</span>
            <el-button
              link
              type="primary"
              size="small"
              data-testid="menu-module-trim-link"
              @click="goModuleManager"
            >
              {{ t("systemMenu.moduleTrim.goModuleManager") }}
            </el-button>
          </span>
        </template>
      </el-alert>

      <div class="menu-page__scroll" :style="{ height: `${height}px` }">
        <el-tree
          v-if="!loadError"
          ref="treeRef"
          v-loading="loading"
          :allow-drop="allowDrop"
          :check-strictly="checkStrictly"
          :data="renderedTree"
          :draggable="auth.rank"
          :expand-on-click-node="false"
          :props="defaultProps"
          :show-checkbox="multiMode"
          class="menu-page__tree"
          highlight-current
          node-key="pk"
          size="small"
          @check="handleCheck"
          @node-click="nodeClick"
          @node-drag-end="handleDrop"
        >
          <template #default="{ node, data }">
            <menu-tree-row
              :auth="auth"
              :busy="busyPks.has(String(data.pk))"
              :data="data"
              :data-pk="String(data.pk)"
              :keyword="filter.keyword"
              :node="node"
              @action="onRowAction"
              @contextmenu="onRowContextMenu"
              @toggle-active="toggleRowActive"
            />
          </template>
        </el-tree>

        <ReStateContainer
          v-if="!loading && loadError"
          state="error"
          :error-text="t('reState.error')"
          :error-detail="loadError"
          :min-height="200"
          data-testid="menu-tree-state"
        >
          <template #error>
            <el-alert
              type="error"
              :closable="false"
              show-icon
              :title="t('reState.error')"
              :description="loadError"
            />
            <div class="mt-3 text-center">
              <el-button type="primary" @click="onRefresh">
                {{ t("plus.retry") }}
              </el-button>
            </div>
          </template>
        </ReStateContainer>
        <ReEmpty
          v-else-if="!loading && !visibleTree.length"
          :description="emptyText"
        />
      </div>
    </div>

    <menu-context-menu
      :actions="contextActions"
      :title="contextMenu.row ? displayTitle(contextMenu.row) : ''"
      :visible="contextMenu.visible"
      :x="contextMenu.x"
      :y="contextMenu.y"
      @close="closeContextMenu"
      @select="code => contextMenu.row && onRowAction(code, contextMenu.row)"
    />
  </div>
</template>

<style lang="scss" scoped>
.menu-page {
  display: flex;
  flex-direction: column;

  &__panel {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--el-bg-color);
    border: 1px solid var(--el-border-color-lighter);
    border-radius: var(--el-border-radius-base);
  }

  /* 高度由 useTreeHeight 实测写入（取代旧实现两处口径不一致的 calc 魔法值） */
  &__scroll {
    padding: var(--space-1) var(--space-2-5) var(--space-2);
    overflow: auto;
  }

  &__banner {
    margin: var(--space-2) var(--space-3) 0;
  }

  /* 行高/字号取 EP 默认档（与列表页一致）：主题改字号档时跟随，不再写死像素 */
  &:deep(.el-tree-node__content) {
    height: var(--el-component-size);
    font-size: var(--el-font-size-base);
  }

  &:deep(.el-tree-node.is-disabled > .el-tree-node__content) {
    color: var(--el-text-color-regular);
  }
}
</style>
