<script lang="ts" setup>
import type { PanelActionGroup, PanelMetaItem } from "./types";

/**
 * 实体管理面板（抽屉内容骨架）：资料区 + 基础信息 + 分组动作。
 *
 * 列表页把行操作从操作列收敛进抽屉的统一模板：`#profile` 插槽承载资料卡
 * （一般放 PanelProfile，页面从行快照构建 PanelProfileData），`metaItems`
 * 承载 label/value 两列信息，`groups` 承载按语义分组的动作按钮（整行可点，
 * 危险动作红色语义），默认插槽承载页面附加区。抽屉装配统一走 openManageDrawer。
 */
defineOptions({ name: "ReActionPanel" });

interface Props {
  /** 动作分组（权限缺失的动作与随之变空的分组由调用方在构建期剔除） */
  groups: PanelActionGroup[];
  /** 基础信息（两列网格）；为空则不渲染该区块 */
  metaItems?: PanelMetaItem[];
}

withDefaults(defineProps<Props>(), {
  metaItems: () => []
});
</script>

<template>
  <div class="re-action-panel">
    <!-- 资料区：页面自绘，卡片样式由本组件统一 -->
    <div v-if="$slots.profile" class="panel-card">
      <slot name="profile" />
    </div>

    <!-- 基础信息 -->
    <dl v-if="metaItems.length" class="meta-grid">
      <div v-for="item in metaItems" :key="item.key" class="meta-item">
        <dt class="meta-label">{{ item.label }}</dt>
        <dd class="meta-value">{{ item.value }}</dd>
      </div>
    </dl>

    <!-- 动作分组：整行可点 -->
    <div v-for="group in groups" :key="group.key" class="action-group">
      <div class="group-title">{{ group.title }}</div>
      <button
        v-for="action in group.actions"
        :key="action.code"
        type="button"
        class="action-item"
        :class="`action-item--${action.type ?? 'primary'}`"
        :disabled="
          (action.loading ? action.loading() : false) ||
          (action.disabled ? action.disabled() : false)
        "
        :aria-busy="action.loading ? action.loading() : false"
        :data-action-code="action.code"
        @click="action.run()"
      >
        <span class="action-icon">
          <!-- 执行中：图标位替换为旋转加载环（同尺寸占位，避免文字跳动） -->
          <span
            v-if="action.loading && action.loading()"
            class="action-spinner"
            aria-hidden="true"
          />
          <el-icon v-else><component :is="action.icon" /></el-icon>
        </span>
        <span class="min-w-0 flex-1">
          <span class="action-label">{{ action.label }}</span>
          <span v-if="action.description" class="action-desc">
            {{ action.description }}
          </span>
        </span>
      </button>
    </div>

    <!-- 页面附加区（如测试结果明细） -->
    <slot />
  </div>
</template>

<style scoped lang="scss">
.re-action-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-0-5) var(--space-0-5) var(--space-3);
}

.panel-card {
  padding: var(--space-4);
  background: var(--el-fill-color-light);
  border-radius: var(--radius-lg);
}

.meta-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-2-5) var(--space-4);
  margin: 0;
}

.meta-item {
  min-width: 0;
}

.meta-label {
  font-size: var(--el-font-size-extra-small);
  line-height: 16px;
  color: var(--el-text-color-secondary);
}

.meta-value {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--el-font-size-small);
  line-height: 20px;
  color: var(--el-text-color-primary);
  white-space: nowrap;
}

.action-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.group-title {
  padding-left: var(--space-0-5);
  font-size: var(--el-font-size-extra-small);
  line-height: 16px;
  color: var(--el-text-color-secondary);
}

/* 动作执行中的加载环：18px 圆环 + 顶边高亮旋转（与按钮图标同尺寸占位） */
.action-spinner {
  display: inline-block;
  width: 1em;
  height: 1em;
  border: 0.125em solid var(--el-color-primary-light-7);
  border-top-color: var(--el-color-primary);
  border-radius: 50%;
  animation: action-spin 0.8s linear infinite;
}

@keyframes action-spin {
  to {
    transform: rotate(360deg);
  }
}

.action-item {
  display: flex;
  gap: var(--space-3);
  align-items: center;
  width: 100%;
  padding: var(--space-2-5) var(--space-3);
  text-align: left;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-lg);
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard);

  &:hover:not(:disabled) {
    background: var(--el-fill-color-light);
    border-color: var(--el-color-primary-light-5);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
}

.action-icon {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  font-size: var(--el-font-size-medium);
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border-radius: var(--radius-lg);
}

.action-label {
  display: block;
  font-size: var(--el-font-size-base);
  line-height: 20px;
  color: var(--el-text-color-primary);
}

.action-desc {
  display: block;
  font-size: var(--el-font-size-extra-small);
  line-height: 16px;
  color: var(--el-text-color-secondary);
}

.action-item--warning {
  .action-icon {
    color: var(--el-color-warning);
    background: var(--el-color-warning-light-9);
  }
}

.action-item--danger {
  .action-icon {
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
  }

  .action-label {
    color: var(--el-color-danger);
  }
}
</style>
