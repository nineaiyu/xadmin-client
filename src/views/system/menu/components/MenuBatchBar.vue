<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { MenuAuths } from "../utils/types";

/**
 * 多选模式的批量操作条：全选 / 取消选中 / 批量启停 / 批量删除 / 退出多选。
 *
 * 批量启停走 batch-update（白名单只有 is_active）：只看 batchUpdate 权限点，
 * 把 partialUpdate 也算进来会让只有单行编辑权的角色点开必 403。
 */
defineOptions({ name: "MenuBatchBar" });

withDefaults(
  defineProps<{
    auth?: MenuAuths;
    checkedCount?: number;
  }>(),
  { auth: () => ({}), checkedCount: 0 }
);

const emit = defineEmits<{
  "select-all": [];
  "clear-selection": [];
  "batch-active": [isActive: boolean];
  "batch-delete": [];
  "toggle-multi": [enabled: boolean];
}>();

const { t } = useI18n();
</script>

<template>
  <div class="menu-batchbar">
    <span class="menu-batchbar__count">
      {{ t("buttons.selected", { count: checkedCount }) }}
    </span>
    <el-button size="small" @click="emit('select-all')">
      {{ t("buttons.selectAll") }}
    </el-button>
    <el-button
      size="small"
      :disabled="!checkedCount"
      @click="emit('clear-selection')"
    >
      {{ t("buttons.unSelectAll") }}
    </el-button>
    <el-button
      v-if="auth.batchUpdate"
      size="small"
      type="primary"
      plain
      :disabled="!checkedCount"
      @click="emit('batch-active', true)"
    >
      {{ t("systemMenu.action.batchEnable") }}
    </el-button>
    <el-button
      v-if="auth.batchUpdate"
      size="small"
      type="warning"
      plain
      :disabled="!checkedCount"
      @click="emit('batch-active', false)"
    >
      {{ t("systemMenu.action.batchDisable") }}
    </el-button>
    <el-button
      v-if="auth.batchDestroy"
      size="small"
      type="danger"
      plain
      :disabled="!checkedCount"
      @click="emit('batch-delete')"
    >
      {{ t("buttons.batchDestroy") }}
    </el-button>
    <el-button link size="small" @click="emit('toggle-multi', false)">
      {{ t("systemMenu.action.exitMulti") }}
    </el-button>
  </div>
</template>

<style lang="scss" scoped>
.menu-batchbar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  padding: var(--space-1-5) var(--space-3);
  background: var(--el-color-primary-light-9);

  &__count {
    font-size: var(--el-font-size-small);
    color: var(--el-color-primary);
  }
}
</style>
