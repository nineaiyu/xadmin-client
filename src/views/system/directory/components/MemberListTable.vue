<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import type { DirectoryMember } from "@/api/identity/directory";
import { formatDateTime } from "@/utils/format";
import { memberInitial, memberPostNames } from "../utils/memberDisplay";

/**
 * 成员列表视图（自 DirectoryMembers 抽出）：找联系方式场景的紧凑行。
 * 只负责渲染与点击上报，数据与分页由宿主组件持有。
 */
defineOptions({ name: "DirectoryMemberListTable" });

defineProps<{ members: DirectoryMember[] }>();

const emit = defineEmits<{ select: [row: DirectoryMember] }>();

const { t, locale } = useI18n();

/** 岗位全名（标签截断时以 title 兜底展示全部） */
const postNames = (row: DirectoryMember): string =>
  memberPostNames(row, locale.value);
</script>

<template>
  <div class="member-list">
    <div class="member-head">
      <span>{{ t("directory.name") }}</span>
      <span class="hidden lg:block">{{ t("directory.dept") }}</span>
      <span class="hidden lg:block">{{ t("directory.posts") }}</span>
      <span class="hidden lg:block">{{ t("directory.email") }}</span>
      <span class="hidden lg:block">{{ t("directory.phone") }}</span>
      <span class="hidden lg:block">{{ t("directory.lastLogin") }}</span>
    </div>
    <button
      v-for="row in members"
      :key="row.pk"
      type="button"
      class="member-row"
      :data-member-pk="row.pk"
      @click="emit('select', row)"
    >
      <span class="flex min-w-0 items-center gap-2">
        <el-avatar :size="28" :src="row.avatar || undefined">
          {{ memberInitial(row) }}
        </el-avatar>
        <span class="min-w-0">
          <span class="block truncate text-sm">
            {{ row.nickname || row.username }}
          </span>
          <span class="block truncate text-xs text-(--el-text-color-secondary)">
            {{ row.username }}
          </span>
        </span>
      </span>
      <span class="hidden min-w-0 truncate lg:block">
        {{ row.dept?.name || "-" }}
      </span>
      <span
        class="hidden min-w-0 items-center gap-1 lg:flex"
        data-testid="member-post"
      >
        <el-tag
          v-if="row.posts?.length"
          size="small"
          type="info"
          effect="plain"
          class="min-w-0"
          :title="postNames(row)"
        >
          {{ row.posts[0].name }}
        </el-tag>
        <el-tag
          v-if="(row.posts?.length || 0) > 1"
          size="small"
          type="info"
          effect="plain"
          class="shrink-0"
        >
          +{{ (row.posts?.length || 0) - 1 }}
        </el-tag>
        <span v-if="!row.posts?.length">-</span>
      </span>
      <span class="hidden truncate text-(--el-text-color-regular) lg:block">
        {{ row.email || "-" }}
      </span>
      <span class="hidden truncate text-(--el-text-color-regular) lg:block">
        {{ row.phone || "-" }}
      </span>
      <span
        class="hidden truncate text-xs text-(--el-text-color-secondary) lg:block"
      >
        {{ formatDateTime(row.last_login) || "-" }}
      </span>
    </button>
  </div>
</template>

<style scoped lang="scss">
@use "@/style/tokens/breakpoints" as bp;

.member-list {
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-lg);
}

.member-head,
.member-row {
  @include bp.above("lg") {
    grid-template-columns:
      minmax(150px, 1.3fr) minmax(0, 0.9fr) minmax(0, 1fr)
      minmax(0, 1.2fr) minmax(0, 0.9fr) minmax(0, 1fr);
  }

  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: var(--space-2);
  align-items: center;
}

.member-head {
  padding: var(--space-2) var(--space-3);
  font-size: var(--font-size-xs);
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

.member-row {
  width: 100%;
  padding: var(--space-2) var(--space-3);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &:last-child {
    border-bottom: none;
  }

  &:hover {
    background: var(--el-fill-color-light);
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
