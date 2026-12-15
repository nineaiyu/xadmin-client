<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { ReRecycleBin, type RecycleBinColumn } from "@/components/RePlusPage";
import { menuApi } from "@/api/system/menu";
import { MenuChoices } from "@/views/system/constants";
import type { MenuAuths, MenuRow } from "../utils/types";

import Add from "~icons/ep/plus";
import Key from "~icons/ep/key";
import Audit from "~icons/ep/document-checked";
import MoreIcon from "~icons/ep/more-filled";
import Upload from "~icons/ep/upload";
import Download from "~icons/ep/download";
import ExpandIcon from "../svg/expand.svg?component";
import UnExpandIcon from "../svg/unexpand.svg?component";
import Reset from "~icons/ri/restart-line";
import Refresh from "~icons/ep/refresh";
import Checked from "~icons/ri/checkbox-multiple-line";

/**
 * 菜单树工具栏「操作区」：新增 / 权限码 / 权限检测 / 导入导出 / 回收站与
 * 「更多」（展开折叠、多选模式、联动开关、重置、刷新）。
 *
 * 按钮显隐只看各自权限点；权限码按钮额外要求当前选中行是页面（菜单）。
 */
defineOptions({ name: "MenuToolbarActions" });

withDefaults(
  defineProps<{
    auth?: MenuAuths;
    selected?: MenuRow | null;
    isExpandAll?: boolean;
    multiMode?: boolean;
  }>(),
  {
    auth: () => ({}),
    selected: null,
    isExpandAll: false,
    multiMode: false
  }
);

const checkStrictly = defineModel<boolean>("checkStrictly", { default: false });

const emit = defineEmits<{
  add: [];
  permissions: [];
  audit: [];
  refresh: [];
  reset: [];
  "toggle-all": [expand: boolean];
  "toggle-multi": [enabled: boolean];
  export: [];
  import: [];
}>();

const { t } = useI18n();

const recycleColumns = computed<RecycleBinColumn[]>(() => [
  { prop: "name", label: t("systemMenu.componentName") },
  { prop: "path", label: t("systemMenu.componentPath") }
]);

const onMoreCommand = (command: string) => {
  if (command === "expand") emit("toggle-all", true);
  else if (command === "collapse") emit("toggle-all", false);
  else if (command === "multi") emit("toggle-multi", true);
  else if (command === "reset") emit("reset");
  else if (command === "refresh") emit("refresh");
  else if (command === "strictly") checkStrictly.value = !checkStrictly.value;
};
</script>

<template>
  <div class="menu-toolbar__actions">
    <el-button
      v-if="auth.create"
      :icon="useRenderIcon(Add)"
      type="primary"
      @click="emit('add')"
    >
      {{ t("buttons.add") }}
    </el-button>
    <el-tooltip
      v-if="auth.permissions"
      :content="t('systemMenu.permissionTip')"
      placement="top"
    >
      <el-button
        :icon="useRenderIcon(Key)"
        :disabled="!selected || selected.menuType !== MenuChoices.MENU"
        @click="emit('permissions')"
      >
        {{ t("systemMenu.addPermissions") }}
      </el-button>
    </el-tooltip>

    <el-tooltip
      v-if="auth.permissionAudit"
      :content="t('systemMenu.permissionAudit.tip')"
      placement="top"
    >
      <el-button :icon="useRenderIcon(Audit)" @click="emit('audit')">
        {{ t("systemMenu.permissionAudit.button") }}
      </el-button>
    </el-tooltip>

    <el-dropdown
      v-if="auth.importData || auth.exportData"
      :hide-on-click="false"
    >
      <el-button>{{ t("systemMenu.importExport") }}</el-button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item v-if="auth.exportData" @click="emit('export')">
            <el-icon><component :is="useRenderIcon(Download)" /></el-icon>
            {{ t("exportImport.export") }}
          </el-dropdown-item>
          <el-dropdown-item v-if="auth.importData" @click="emit('import')">
            <el-icon><component :is="useRenderIcon(Upload)" /></el-icon>
            {{ t("exportImport.import") }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <re-recycle-bin
      v-if="auth.recycleList"
      :api="menuApi"
      locale-name="systemMenu"
      :columns="recycleColumns"
      :can-restore="!!auth.recycleRestore"
      :can-purge="!!auth.recyclePurge"
      @changed="emit('refresh')"
    />

    <el-dropdown @command="onMoreCommand">
      <IconifyIconOffline
        :icon="MoreIcon"
        :aria-label="t('layout.more')"
        class="menu-toolbar__more"
        width="18px"
      />
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="expand" :disabled="multiMode">
            <el-icon>
              <component
                :is="useRenderIcon(isExpandAll ? UnExpandIcon : ExpandIcon)"
              />
            </el-icon>
            {{
              isExpandAll ? t("buttons.collapseAll") : t("buttons.expendAll")
            }}
          </el-dropdown-item>
          <el-dropdown-item command="multi" :disabled="multiMode">
            <el-icon><component :is="useRenderIcon(Checked)" /></el-icon>
            {{ t("systemMenu.action.multiMode") }}
          </el-dropdown-item>
          <el-dropdown-item command="strictly">
            <el-icon><component :is="useRenderIcon(Checked)" /></el-icon>
            {{
              checkStrictly
                ? t("buttons.checkUnStrictly")
                : t("buttons.checkStrictly")
            }}
          </el-dropdown-item>
          <el-dropdown-item command="reset" divided>
            <el-icon><component :is="useRenderIcon(Reset)" /></el-icon>
            {{ t("buttons.reset") }}
          </el-dropdown-item>
          <el-dropdown-item command="refresh">
            <el-icon><component :is="useRenderIcon(Refresh)" /></el-icon>
            {{ t("buttons.reload") }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<style lang="scss" scoped>
.menu-toolbar {
  &__actions {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  &__more {
    cursor: pointer;
  }
}
</style>
