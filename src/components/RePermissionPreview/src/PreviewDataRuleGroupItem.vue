<script lang="ts" setup>
// 单条数据权限授权组：组名 + 生效模式 + 绑定菜单标记 + 规则表。
// 用户预览（个人/部门链/角色授权）与角色预览共用，避免重复模板样式。
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { PreviewDataRuleGroup } from "@/api/types/permission-preview";
import { formatList } from "@/utils/listFormat";
import PreviewRuleGroupTable from "./PreviewRuleGroupTable.vue";
import { translateMenuTitle } from "./title";

defineOptions({ name: "PreviewDataRuleGroupItem" });

const props = defineProps<{ group: PreviewDataRuleGroup }>();

const { t, locale } = useI18n();

const modeLabel = computed(() => {
  if (props.group.mode_type === 0) return t("permissionPreview.modeOr");
  if (props.group.mode_type === 1) return t("permissionPreview.modeAnd");
  return String(props.group.mode_type);
});

const groupTitle = computed(() => {
  const menus = props.group.menus.length
    ? ` · ${t("permissionPreview.boundMenus")}: ${formatList(
        props.group.menus.map(m => translateMenuTitle(m.title)),
        locale.value
      )}`
    : ` · ${t("permissionPreview.generalGrant")}`;
  return `${props.group.name} [${modeLabel.value}]${menus}`;
});
</script>

<template>
  <div>
    <div class="mb-1 flex items-center gap-1 text-sm font-medium">
      <span>{{ groupTitle }}</span>
      <el-tooltip
        v-if="group.menu_scoped"
        :content="t('permissionPreview.menuScopedHint')"
      >
        <el-tag size="small" type="info">
          {{ t("permissionPreview.boundMenus") }}
        </el-tag>
      </el-tooltip>
      <el-tag v-if="!group.is_active" size="small" type="info">
        {{ t("permissionPreview.disabled") }}
      </el-tag>
    </div>
    <PreviewRuleGroupTable :rules="group.rules" />
  </div>
</template>
