<script lang="ts" setup>
import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import ReEmpty from "@/components/ReEmpty";
import { useRouter } from "vue-router";
import { PALETTE_LISTBOX_ID, paletteOptionId } from "../paletteA11y";
import { applyPaletteComboboxRole } from "../paletteA11y";
import { shouldShowPaletteEmpty } from "../paletteEmpty";
import SearchResult from "./SearchResult.vue";
import SearchFooter from "./SearchFooter.vue";
import { useNav } from "@/layout/hooks/useNav";
import { useCommandPalette } from "../useCommandPalette";
import SearchHistory from "./SearchHistory.vue";
import { useMenuSearch } from "../useMenuSearch";
import { useMenuSearchHistory } from "../useMenuSearchHistory";
import type { InputInstance } from "element-plus";
import { computed, ref, watch } from "vue";
import SearchGlobalResults from "./SearchGlobalResults.vue";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import SearchIcon from "~icons/ri/search-line";
import AskAiIcon from "~icons/ri/robot-2-line";
import LoadingIcon from "~icons/ri/loader-4-line";

interface Props {
  /** 弹窗显隐 */
  value: boolean;
}

const { device, t } = useNav();
const emit = defineEmits<{
  "update:value": [val: boolean];
}>();
const props = withDefaults(defineProps<Props>(), {});

const router = useRouter();

const resultRef = ref();
const historyRef = ref();
const scrollbarRef = ref();
const inputRef = ref<InputInstance | null>(null);

const show = computed({
  get() {
    return props.value;
  },
  set(val: boolean) {
    emit("update:value", val);
  }
});

// 检索：关键词 / 菜单命中 / 激活项 / 全局（跨实体）分组，实现见 useMenuSearch
const {
  keyword,
  activePath,
  resultOptions,
  globalGroups,
  globalLoading,
  globalSearchAuth,
  askAiAuth,
  handleSearch,
  goGlobalResult,
  runAskAi,
  resetSearch
} = useMenuSearch({ close: () => handleClose() });

// 历史与收藏的本地持久化，实现见 useMenuSearchHistory
const {
  historyOptions,
  historyPath,
  getHistory,
  saveHistory,
  updateHistory,
  handleDelete,
  handleCollect,
  handleDrag
} = useMenuSearchHistory({ resultOptions, activePath });

watch(
  () => props.value,
  newValue => {
    if (newValue) getHistory();
  }
);

/** 命令面板：Cmd/Ctrl+K 唤起（已开再按关闭）+ 快捷动作 + 键盘全导航（实现见 useCommandPalette） */
const {
  commandItems,
  commandActive,
  globalActive,
  askAiActive,
  activeNav,
  handleEnter,
  runQuickAction
} = useCommandPalette({
  t,
  router,
  show,
  keyword,
  resultOptions,
  historyOptions,
  globalGroups,
  activePath,
  historyPath,
  askAiVisible: computed(() => askAiAuth.value && keyword.value.trim() !== ""),
  scrollTo,
  goGlobalResult,
  runAskAi,
  saveHistory,
  updateHistory,
  handleClose
});

/**
 * aria-activedescendant：指向当前导航选中项（activeNav 是唯一导航指针，键形
 * cmd:<id> / 菜单路径 / global:<组>:<pk> / ask:ai / 历史路径）；各选项节点
 * 以 paletteOptionId 同源声明 id（读屏按指针播报选中项，键盘 ↑↓/Enter 既有）。
 */
const activeOptionId = computed(() =>
  activeNav.value ? paletteOptionId(activeNav.value) : undefined
);

const showSearchResult = computed(() => {
  return keyword.value && resultOptions.value.length > 0;
});

const showSearchHistory = computed(() => {
  return !keyword.value && historyOptions.value.length > 0;
});

const showEmpty = computed(() =>
  shouldShowPaletteEmpty({
    keyword: keyword.value,
    historyCount: historyOptions.value.length,
    commandCount: commandItems.value.length,
    resultCount: resultOptions.value.length,
    globalGroupCount: globalGroups.value.length,
    globalLoading: globalLoading.value,
    // 「问 AI」可见时即使零命中也有可执行出口，不算空态
    hasAskAiEntry: askAiAuth.value && keyword.value.trim() !== ""
  })
);

function handleClose() {
  show.value = false;
  /** 延时处理防止用户看到某些操作 */
  setTimeout(() => {
    resetSearch();
    historyPath.value = "";
  }, 200);
}

function scrollTo(index: number) {
  const ref = resultOptions.value.length ? resultRef.value : historyRef.value;
  const scrollTop = ref.handleScroll(index);
  scrollbarRef.value.setScrollTop(scrollTop);
}
</script>

<template>
  <OverlayDialog
    v-model="show"
    :before-close="handleClose"
    :show-close="false"
    :style="{
      borderRadius: '6px'
    }"
    :width="device === 'mobile' ? '80vw' : 'min(40vw, 560px)'"
    append-to-body
    class="pure-search-dialog"
    top="5vh"
    @closed="inputRef?.blur()"
    @opened="inputRef?.focus()"
  >
    <el-input
      ref="inputRef"
      v-model="keyword"
      :placeholder="t('layout.searchPlaceholder')"
      clearable
      size="large"
      aria-haspopup="listbox"
      :aria-expanded="show"
      :aria-controls="PALETTE_LISTBOX_ID"
      :aria-activedescendant="activeOptionId"
      @vue:mounted="applyPaletteComboboxRole(inputRef)"
      @input="handleSearch"
    >
      <template #prefix>
        <IconifyIconOffline :icon="SearchIcon" class="text-primary size-6" />
      </template>
    </el-input>
    <div
      :id="PALETTE_LISTBOX_ID"
      class="search-content"
      role="listbox"
      :aria-label="t('layout.searchPlaceholder')"
    >
      <el-scrollbar
        ref="scrollbarRef"
        data-testid="palette-results-scrollbar"
        max-height="calc(90dvh - 140px)"
      >
        <!-- 命令面板：无关键字时的快捷动作（键盘 ↑↓ 可达，Enter 执行） -->
        <div
          v-if="!keyword && commandItems.length"
          data-testid="command-palette"
        >
          <div class="px-5 py-1.5 text-xs text-fg-muted">
            {{ t("commandPalette.title") }}
          </div>
          <div
            v-for="item in commandItems"
            :id="paletteOptionId(item.id)"
            :key="item.id"
            class="mx-2.5 my-0.5 flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fill-muted"
            :class="{
              'bg-fill-muted': commandActive === item.id
            }"
            role="option"
            :aria-selected="commandActive === item.id"
            :data-testid="`command-${item.id.replace('cmd:', '')}`"
            :data-active="commandActive === item.id ? 'true' : undefined"
            @click="runQuickAction(item.id)"
          >
            <component :is="useRenderIcon(item.icon)" class="size-4" />
            <span class="truncate text-fg">
              {{ item.title }}
            </span>
          </div>
        </div>
        <ReEmpty v-if="showEmpty" :description="t('layout.noData')" />
        <!-- 全局检索在途：跨实体结果未到，先给加载反馈（此时不判定为空态） -->
        <div
          v-if="keyword && globalLoading"
          data-testid="search-loading"
          role="status"
          aria-live="polite"
          class="mx-5 my-2 flex items-center gap-2 text-xs text-fg-muted"
        >
          <IconifyIconOffline :icon="LoadingIcon" class="size-4 animate-spin" />
          {{ t("labels.loading") }}
        </div>
        <SearchHistory
          v-if="showSearchHistory"
          ref="historyRef"
          v-model:value="historyPath"
          :options="historyOptions"
          @click="handleEnter"
          @collect="handleCollect"
          @delete="handleDelete"
          @drag="handleDrag"
        />
        <SearchResult
          v-if="showSearchResult"
          ref="resultRef"
          v-model:value="activePath"
          :options="resultOptions"
          @click="handleEnter"
        />
        <SearchGlobalResults
          v-if="globalSearchAuth && keyword && globalGroups.length"
          :groups="globalGroups"
          :active-key="globalActive"
          @select="goGlobalResult"
        />
        <!-- 问 AI：搜索词不是菜单/实体命中时的自然语言出口（权限同问答入口） -->
        <div
          v-if="askAiAuth && keyword"
          data-testid="ask-ai-entry"
          :data-active="askAiActive ? 'true' : undefined"
        >
          <div class="px-5 py-1.5 text-xs text-fg-muted">
            {{ t("commandPalette.askAi") }}
          </div>
          <div
            :id="paletteOptionId('ask:ai')"
            class="mx-2.5 my-0.5 flex cursor-pointer items-center gap-2 rounded px-2.5 py-1.5 text-sm hover:bg-fill-muted"
            :class="{ 'bg-fill-muted': askAiActive }"
            role="option"
            :aria-selected="askAiActive !== ''"
            @click="runAskAi"
          >
            <IconifyIconOffline :icon="AskAiIcon" class="size-4 text-primary" />
            <span class="truncate text-fg">
              {{ keyword.trim() }}
            </span>
          </div>
        </div>
      </el-scrollbar>
    </div>
    <template #footer>
      <SearchFooter :total="resultOptions.length" />
    </template>
  </OverlayDialog>
</template>

<style lang="scss" scoped>
.search-content {
  margin-top: var(--space-3);
}
</style>
