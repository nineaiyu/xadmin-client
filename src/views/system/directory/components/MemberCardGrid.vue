<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { DirectoryMember } from "@/api/identity/directory";
import { hasMemberProfile, memberInitial } from "../utils/memberDisplay";

/**
 * 成员卡片视图（自 DirectoryMembers 抽出）：认人场景的大头像 + 岗位 + 联系方式。
 * 只负责渲染与点击上报，数据与分页由宿主组件持有。
 */
defineOptions({ name: "DirectoryMemberCardGrid" });

defineProps<{ members: DirectoryMember[] }>();

const emit = defineEmits<{ select: [row: DirectoryMember] }>();

const { t } = useI18n();
</script>

<template>
  <div class="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3">
    <button
      v-for="row in members"
      :key="row.pk"
      type="button"
      class="member-card"
      :data-member-pk="row.pk"
      @click="emit('select', row)"
    >
      <el-avatar :size="44" :src="row.avatar || undefined">
        {{ memberInitial(row) }}
      </el-avatar>
      <div class="min-w-0 flex-1">
        <div class="flex items-baseline gap-1.5">
          <span class="truncate text-sm font-medium">
            {{ row.nickname || row.username }}
          </span>
          <span
            v-if="row.nickname"
            class="truncate text-xs text-(--el-text-color-secondary)"
          >
            {{ row.username }}
          </span>
        </div>
        <div class="mt-1 flex min-h-5 flex-wrap items-center gap-1">
          <el-tag
            v-for="item in row.posts?.slice(0, 2)"
            :key="item.pk"
            size="small"
            type="info"
            effect="plain"
          >
            {{ item.name }}
          </el-tag>
          <span
            v-if="!row.posts?.length"
            class="text-xs text-(--el-text-color-secondary)"
          >
            {{ t("directory.noPost") }}
          </span>
        </div>
        <div
          class="mt-1.5 space-y-0.5 text-xs text-(--el-text-color-secondary)"
        >
          <template v-if="hasMemberProfile(row)">
            <div v-if="row.dept?.name" class="truncate" :title="row.dept.name">
              {{ t("directory.dept") }}: {{ row.dept.name }}
            </div>
            <div v-if="row.email" class="truncate" :title="row.email">
              {{ row.email }}
            </div>
            <div v-if="row.phone" class="truncate" :title="row.phone">
              {{ row.phone }}
            </div>
          </template>
          <div v-else>{{ t("directory.noContact") }}</div>
        </div>
      </div>
    </button>
  </div>
</template>

<style scoped lang="scss">
.member-card {
  display: flex;
  gap: var(--space-3);
  width: 100%;
  padding: var(--space-3);
  overflow: hidden;
  text-align: left;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-lg);
  transition:
    border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard),
    transform var(--duration-instant) var(--ease-standard);

  &:hover {
    border-color: var(--el-color-primary-light-5);
    box-shadow: var(--el-box-shadow-lighter);
  }

  &:active {
    transform: scale(0.99); // 按下微缩反馈

    @media (prefers-reduced-motion: reduce) {
      transform: none;
    }
  }

  // 岗位标签宽约束：flex 单元格内标签按省略号截断（全名由 title 兜底）
  :deep(.el-tag) {
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
  }

  :deep(.el-tag__content) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
