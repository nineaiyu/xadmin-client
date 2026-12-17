<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { MenuChoices } from "@/views/system/constants";

/**
 * 菜单树工具栏「定位区」：关键字搜索（⌘/Ctrl + K 聚焦）、类型 / 状态 /
 * 展开层级筛选与统计摘要。只做筛选条件读写，过滤在数据层完成。
 */
defineOptions({ name: "MenuToolbarLocate" });

const props = defineProps<{
  stats: {
    total: number;
    directory: number;
    menu: number;
    permission: number;
    inactive: number;
    /** 属于已停用模块的节点数（旧调用方可缺省） */
    moduleDisabled?: number;
  };
  /** 当前筛选命中数（未筛选时父级传 0，不展示命中标签） */
  matchCount?: number;
}>();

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

const { t } = useI18n();
const searchRef = ref();

const typeOptions = computed(() => [
  { value: "all" as const, label: t("systemMenu.filter.allType") },
  { value: MenuChoices.DIRECTORY, label: t("systemMenu.directory") },
  { value: MenuChoices.MENU, label: t("systemMenu.menu") },
  { value: MenuChoices.PERMISSION, label: t("systemMenu.permissions") }
]);

const statusOptions = computed(() => [
  { value: "all" as const, label: t("systemMenu.filter.allStatus") },
  { value: "active" as const, label: t("systemMenu.filter.active") },
  { value: "inactive" as const, label: t("systemMenu.filter.inactive") }
]);

const moduleStatusOptions = computed(() => [
  { value: "all" as const, label: t("systemMenu.filter.allModule") },
  { value: "disabled" as const, label: t("systemMenu.filter.disabledModule") },
  { value: "normal" as const, label: t("systemMenu.filter.normalModule") }
]);

const levelOptions = computed(() => [
  { value: 1 as const, label: t("systemMenu.filter.level1") },
  { value: 2 as const, label: t("systemMenu.filter.level2") },
  { value: 3 as const, label: t("systemMenu.filter.levelAll") }
]);

/** ⌘/Ctrl + K 聚焦搜索（列表页通用习惯；输入控件内不劫持组合键，如输入框选中全部） */
const onKeydown = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement | null;
  const inEditable =
    !!target &&
    (target.isContentEditable ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
  if (
    !inEditable &&
    (event.metaKey || event.ctrlKey) &&
    event.key.toLowerCase() === "k"
  ) {
    event.preventDefault();
    searchRef.value?.focus?.();
  }
};

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));

const statsSummary = computed(() =>
  t("systemMenu.stats.summary", {
    total: props.stats.total,
    directory: props.stats.directory,
    menu: props.stats.menu,
    permission: props.stats.permission
  })
);
</script>

<template>
  <div class="menu-toolbar__locate">
    <el-input
      ref="searchRef"
      v-model="keyword"
      class="menu-toolbar__search"
      clearable
      size="default"
      :placeholder="t('systemMenu.searchPlaceholder')"
    >
      <template #prefix>
        <IconifyIconOffline icon="ri/search-line" />
      </template>
      <template #suffix>
        <span class="menu-toolbar__kbd">⌘K</span>
      </template>
    </el-input>
    <el-select
      v-model="menuType"
      class="menu-toolbar__select"
      size="default"
      :aria-label="t('systemMenu.filter.typeLabel')"
    >
      <el-option
        v-for="item in typeOptions"
        :key="String(item.value)"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
    <el-select
      v-model="status"
      class="menu-toolbar__select"
      size="default"
      :aria-label="t('systemMenu.filter.statusLabel')"
    >
      <el-option
        v-for="item in statusOptions"
        :key="item.value"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
    <el-select
      v-model="moduleStatus"
      class="menu-toolbar__select"
      size="default"
      :aria-label="t('systemMenu.filter.moduleLabel')"
    >
      <el-option
        v-for="item in moduleStatusOptions"
        :key="item.value"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
    <el-select
      v-model="expandLevel"
      class="menu-toolbar__select"
      size="default"
      :aria-label="t('systemMenu.filter.levelLabel')"
    >
      <el-option
        v-for="item in levelOptions"
        :key="item.value"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
    <span class="menu-toolbar__stats">
      {{ statsSummary }}
      <el-tag
        v-if="stats.inactive"
        class="menu-toolbar__tag ml-1"
        effect="light"
        size="small"
        type="info"
      >
        {{ t("systemMenu.stats.inactive", { count: stats.inactive }) }}
      </el-tag>
      <el-tag
        v-if="stats.moduleDisabled"
        class="menu-toolbar__tag menu-toolbar__tag--clickable ml-1"
        effect="light"
        size="small"
        type="warning"
        role="button"
        tabindex="0"
        data-testid="menu-module-disabled-stat"
        @click="moduleStatus = 'disabled'"
        @keydown.enter.prevent="moduleStatus = 'disabled'"
      >
        {{
          t("systemMenu.stats.moduleDisabled", { count: stats.moduleDisabled })
        }}
      </el-tag>
      <el-tag
        v-if="matchCount"
        class="menu-toolbar__tag ml-1"
        effect="light"
        size="small"
        type="primary"
      >
        {{ t("systemMenu.stats.matched", { count: matchCount }) }}
      </el-tag>
    </span>
  </div>
</template>

<style lang="scss" scoped>
.menu-toolbar {
  &__locate {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }

  &__search {
    width: 260px;
  }

  &__select {
    width: 120px;
  }

  &__stats {
    display: inline-flex;
    align-items: center;
    font-size: var(--el-font-size-extra-small);

    /* 小字号必须满足 AA 对比度：secondary(#909399) 在白底仅 3:1，改用 regular(5.4:1) */
    color: var(--el-text-color-regular);
  }

  &__kbd {
    font-size: var(--font-size-2xs);
    color: var(--el-text-color-regular);
  }

  /* el-tag 的 light 效果文字色取主题色（白底对比不足）：统一覆写为 regular */
  &__tag {
    --el-tag-text-color: var(--el-text-color-regular);

    &--clickable {
      cursor: pointer;
    }
  }
}
</style>
