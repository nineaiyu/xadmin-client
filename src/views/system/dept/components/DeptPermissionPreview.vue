<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type {
  DeptPreviewResult,
  PreviewDataRuleGroup
} from "@/api/types/permission-preview";
import ReEmpty from "@/components/ReEmpty";
import {
  PREVIEW_FETCHERS,
  PreviewDescriptions,
  PreviewFieldMatrix,
  PreviewMenuTree,
  PreviewNotes,
  PreviewRuleGroupTable,
  PreviewStatusTag,
  PreviewUsersTable,
  RePermissionPreviewShell,
  toFieldMatrixEntries,
  translateMenuTitle,
  usePermissionPreview
} from "@/components/RePermissionPreview";
import { formatList } from "@/utils/listFormat";

defineOptions({ name: "DeptPermissionPreview" });

/**
 * 部门授权只读预览（弹层内容组件形态）。
 *
 * 由页面经 `addDrawer` 打开（抽屉体系收敛，不在模板手挂 el-drawer）：
 * 挂载即按行主键加载数据，关闭即销毁（destroyOnClose）。
 */
const props = defineProps<{ row: { pk?: string | number } }>();

const { t, locale } = useI18n();

const { loading, data: preview } = usePermissionPreview<DeptPreviewResult>(
  PREVIEW_FETCHERS.dept,
  () => props.row.pk
);

/** 生效模式文案：单规则时与后端 rule_text 同口径按「或模式」展示 */
function groupModeText(group: PreviewDataRuleGroup): string {
  const mode = group.rules.length === 1 ? 0 : group.mode_type;
  return mode === 1
    ? t("permissionPreview.modeAnd")
    : t("permissionPreview.modeOr");
}

/** 绑定菜单标题（词条化标题先翻译；过多时折叠为「等 N 个」） */
function boundMenusText(group: PreviewDataRuleGroup): string {
  const titles = group.menus.map(item => translateMenuTitle(item.title));
  const shown = formatList(titles.slice(0, 8), locale.value);
  return titles.length > 8
    ? t("permissionPreview.moreTitles", { shown, count: titles.length })
    : shown;
}
</script>

<template>
  <RePermissionPreviewShell
    v-slot="{ data }"
    :loading="loading"
    :data="preview"
  >
    <!-- 部门信息 -->
    <PreviewDescriptions :title="t('permissionPreview.deptInfo')">
      <el-descriptions-item :label="t('systemDept.name')">
        {{ data.dept.name }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('systemDept.code')">
        {{ data.dept.code }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('permissionPreview.status')">
        <PreviewStatusTag :active="data.dept.is_active" />
      </el-descriptions-item>
      <el-descriptions-item :label="t('permissionPreview.deptParent')">
        {{ data.dept.parent?.name || "-" }}
      </el-descriptions-item>
      <el-descriptions-item :label="t('permissionPreview.deptLeader')">
        <span v-if="data.dept.leader">
          {{ data.dept.leader.nickname || data.dept.leader.username }}
        </span>
        <span v-else>-</span>
      </el-descriptions-item>
      <el-descriptions-item :label="t('permissionPreview.deptChildren')">
        {{ data.dept.active_child_count }} / {{ data.dept.child_count }}
      </el-descriptions-item>
    </PreviewDescriptions>

    <PreviewNotes :notes="data.notes" />

    <el-collapse
      class="mt-3"
      :model-value="['roles', 'menu', 'data', 'field', 'users']"
    >
      <!-- 挂载角色 -->
      <el-collapse-item
        :title="`${t('permissionPreview.rolesGranted')}（${data.roles.length}）`"
        name="roles"
      >
        <div v-if="data.roles.length" class="flex flex-wrap gap-1">
          <el-tag
            v-for="role in data.roles"
            :key="role.pk"
            :type="role.is_active ? 'primary' : 'info'"
            size="small"
          >
            {{ role.name }}（{{ role.code }}）
          </el-tag>
        </div>
        <ReEmpty
          v-else
          :description="t('permissionPreview.noRoles')"
          :image-size="70"
        />
      </el-collapse-item>

      <!-- 可见菜单（部门角色并集） -->
      <el-collapse-item :title="t('permissionPreview.menuTree')" name="menu">
        <PreviewMenuTree :data="data.menu_tree" />
      </el-collapse-item>

      <!-- 部门数据权限 -->
      <el-collapse-item
        :title="`${t('permissionPreview.dataGrant')}（${data.data_permissions.rules.length}）`"
        name="data"
      >
        <el-alert
          v-if="!data.data_permissions.enabled"
          :title="t('permissionPreview.dataDisabled')"
          class="mb-2"
          :closable="false"
          show-icon
          type="info"
        />
        <template v-if="data.data_permissions.rules.length">
          <div
            v-for="group in data.data_permissions.rules"
            :key="group.pk"
            class="mb-4"
          >
            <!-- 授权组头：名称 + 生效模式 + 绑定菜单（悬停看明细） -->
            <div class="mb-2 flex flex-wrap items-center gap-2 text-sm">
              <span class="font-medium">{{ group.name }}</span>
              <el-tag size="small" type="info">{{
                groupModeText(group)
              }}</el-tag>
              <el-tooltip
                v-if="group.menu_scoped"
                :content="boundMenusText(group)"
              >
                <el-tag size="small" type="info">
                  {{ t("permissionPreview.boundMenus") }}（{{
                    group.menus.length
                  }}）
                </el-tag>
              </el-tooltip>
              <el-tag v-if="!group.is_active" size="small" type="info">
                {{ t("permissionPreview.disabled") }}
              </el-tag>
            </div>
            <!-- 规则逐条成表：与用户预览同口径，避免长文案挤成一段 -->
            <PreviewRuleGroupTable :rules="group.rules" />
          </div>
        </template>
        <ReEmpty
          v-else
          :description="t('permissionPreview.noGrantAtLevel')"
          :image-size="70"
        />
      </el-collapse-item>

      <!-- 字段权限（部门角色配置） -->
      <el-collapse-item
        :title="`${t('permissionPreview.fieldPermission')}（${data.field_permissions.length}）`"
        name="field"
      >
        <el-alert
          v-if="!data.field_permission_enabled"
          :title="t('permissionPreview.fieldDisabled')"
          class="mb-2"
          :closable="false"
          show-icon
          type="info"
        />
        <el-alert
          :title="t('permissionPreview.fieldBlank')"
          class="mb-2"
          :closable="false"
          show-icon
          type="info"
        />
        <PreviewFieldMatrix
          v-if="data.field_permissions.length"
          compact
          :entries="toFieldMatrixEntries(data.field_permissions)"
        />
      </el-collapse-item>

      <!-- 成员采样 -->
      <el-collapse-item
        :title="`${t('permissionPreview.deptMembers')}（${data.users.total}）`"
        name="users"
      >
        <PreviewUsersTable :data="data.users" />
      </el-collapse-item>
    </el-collapse>
  </RePermissionPreviewShell>
</template>
