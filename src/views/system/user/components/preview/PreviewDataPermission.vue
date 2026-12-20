<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { PreviewDataRuleGroupItem } from "@/components/RePermissionPreview";
import type { PreviewDataPermissions } from "@/api/types/permission-preview";

defineOptions({ name: "PreviewDataPermission" });

const props = defineProps<{
  data: PreviewDataPermissions;
}>();

const { t } = useI18n();

/** 角色维度授权分组（兼容未下发 role_grants 的旧载荷） */
const roleGrants = computed(() => props.data.role_grants ?? []);

const hasContent = computed(
  () =>
    props.data.personal.length > 0 ||
    props.data.dept_chain.length > 0 ||
    roleGrants.value.length > 0
);
</script>

<template>
  <div>
    <el-alert
      v-if="data.superuser_bypass"
      :title="t('permissionPreview.superuserBypass')"
      type="success"
      :closable="false"
      show-icon
      class="mb-2"
    />
    <el-alert
      v-else-if="!data.has_any_grant"
      :title="t('permissionPreview.noGrant')"
      type="warning"
      :closable="false"
      show-icon
      class="mb-2"
    />
    <el-alert
      v-if="!data.enabled"
      :title="t('permissionPreview.dataDisabled')"
      type="info"
      :closable="false"
      show-icon
      class="mb-2"
    />

    <el-collapse v-if="hasContent">
      <el-collapse-item
        v-if="data.personal.length"
        :title="`${t('permissionPreview.personal')}（${data.personal.length}）`"
        name="personal"
      >
        <PreviewDataRuleGroupItem
          v-for="group in data.personal"
          :key="group.pk"
          :group="group"
          class="mb-3"
        />
      </el-collapse-item>

      <el-collapse-item
        v-for="chain in data.dept_chain"
        :key="chain.dept.pk"
        :name="chain.dept.pk"
      >
        <template #title>
          <span>
            {{
              t("permissionPreview.deptChainTitle", {
                name: chain.dept.name,
                relation: t(`permissionPreview.relation_${chain.relation}`),
                count: chain.permissions.length
              })
            }}
          </span>
          <el-tag
            v-if="chain.is_active === false"
            class="ml-2"
            size="small"
            type="info"
          >
            {{ t("permissionPreview.disabled") }}
          </el-tag>
        </template>
        <el-alert
          v-if="chain.is_active === false"
          :closable="false"
          :title="t('permissionPreview.inactiveDeptHint')"
          class="mb-2"
          show-icon
          type="warning"
        />
        <ReEmpty
          v-if="!chain.permissions.length"
          :description="t('permissionPreview.noGrantAtLevel')"
          :image-size="60"
        />
        <PreviewDataRuleGroupItem
          v-for="group in chain.permissions"
          :key="group.pk"
          :group="group"
          class="mb-3"
        />
      </el-collapse-item>

      <el-collapse-item
        v-if="roleGrants.length"
        :title="`${t('permissionPreview.roleGrants')}（${roleGrants.length}）`"
        name="role_grants"
      >
        <div v-for="grant in roleGrants" :key="grant.role.pk" class="mb-3">
          <div
            class="mb-1 flex flex-wrap items-center gap-1 text-sm font-medium"
          >
            <span>{{ grant.role.name }}（{{ grant.role.code }}）</span>
            <el-tag v-if="!grant.effective" size="small" type="warning">
              {{ t("permissionPreview.ineffective") }}
            </el-tag>
          </div>
          <el-alert
            v-if="!grant.effective"
            :title="t('permissionPreview.inactiveRoleHint')"
            type="warning"
            :closable="false"
            show-icon
            class="mb-2"
          />
          <PreviewDataRuleGroupItem
            v-for="group in grant.permissions"
            :key="group.pk"
            :group="group"
            class="mb-2"
          />
        </div>
      </el-collapse-item>
    </el-collapse>

    <el-alert
      :title="data.semantic_note"
      type="info"
      :closable="false"
      class="mt-2"
    />
  </div>
</template>
