<script setup lang="ts">
import { emitter } from "@/utils/mitt";
import { useTags } from "../../hooks/useTag";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { onClickOutside } from "@vueuse/core";
import TagChrome from "./components/TagChrome.vue";
import { computed, ref, watch, toRaw, onMounted, onBeforeUnmount } from "vue";
import { delay, useGlobal, useResizeObserver } from "@pureadmin/utils";

import { useTagScroll } from "./hooks/useTagScroll";
import { useTagActions } from "./hooks/useTagActions";
import { useTagDrag } from "./hooks/useTagDrag";
import { syncMoreMenuForRoute } from "./hooks/tagContextMenu";
import { useListAppendAnimation } from "@/hooks/useListAppendAnimation";
import type { RouteConfigs } from "@/layout/types";

import ArrowDown from "~icons/ri/arrow-down-s-line";
import ArrowRightSLine from "~icons/ri/arrow-right-s-line";
import ArrowLeftSLine from "~icons/ri/arrow-left-s-line";
import RefreshRight from "~icons/ep/refresh-right";
import Fullscreen from "~icons/ri/fullscreen-fill";
import ExitFullscreen from "~icons/ri/fullscreen-exit-fill";

/** 页签键盘关闭（Delete）：与可视关闭按钮同口径（首页签 / 固定页签不关闭） */
function closeTagByKeyboard(item: RouteConfigs, index: number) {
  if (index === 0 || isFixedTag.value(item)) return;
  deleteMenu(item);
}

const {
  Close,
  route,
  router,
  visible,
  hideTags,
  instance,
  tagsStyle,
  multiTags,
  tagsViews,
  buttonTop,
  buttonLeft,
  translateX,
  isFixedTag,
  contentMaximized,
  activeIndex,
  getTabStyle,
  isScrolling,
  iconIsActive,
  linkIsActive,
  currentSelect,
  scheduleIsActive,
  getContextMenuStyle,
  closeMenu,
  onContentFullScreen,
  onMouseenter,
  onMouseleave,
  transformI18n
} = useTags();

const containerDom = ref();
const contextmenuRef = ref();
const { $storage } = useGlobal<GlobalPropertiesApi>();

/** 中键关闭页签（默认开） */
const middleClickClose = computed(
  () => $storage?.configure?.tagsMiddleClickClose ?? true
);

/** 滚轮横向滚动页签条（默认开） */
const tagsWheelSwitch = computed(
  () => $storage?.configure?.tagsWheelSwitch ?? true
);

/** 页签条细分开关（默认全开）：页签图标 / 刷新按钮 / 更多按钮 */
const tagsShowIcon = computed(() => $storage?.configure?.tagsShowIcon ?? true);
const tagsShowRefresh = computed(
  () => $storage?.configure?.tagsShowRefresh ?? true
);
const tagsShowMore = computed(() => $storage?.configure?.tagsShowMore ?? true);

/** 页签栏内的「内容最大化」按钮（等同右键菜单「最大化 / 还原」） */
const tagsShowMaximize = computed(
  () => $storage?.configure?.tagsShowMaximize ?? false
);
/** 最大化态：面板「隐藏侧栏」与页签「内容最大化」共用一个读取口径 */
const maximizeOn = contentMaximized;
/**
 * 最大化 / 还原按钮显隐：偏好开启时常态显示；已处于最大化态时强制显示，
 * 否则偏好关闭的用户进入最大化后顶栏消失、页签栏又没有还原入口。
 */
const showMaximizeButton = computed(
  () => tagsShowMaximize.value || maximizeOn.value
);

/**
 * 页签 v-for 的稳定 key（path + query，与 store 的去重口径一致）。
 *
 * 不能用下标做 key：拖拽排序由 sortable 直接搬动 DOM，Vue 的下标补丁会把
 * 「搬动过」的节点按老位置写文本，等于把排序结果抵消（实测：store 已更新为新序，
 * 界面仍是旧序）。
 */
function tagKey(item: { path?: string; query?: unknown }) {
  return `${item?.path ?? ""}-${JSON.stringify(item?.query ?? {})}`;
}

/** 新增页签的进入动画标记：仅「尾部追加」播一次（刷新恢复页签 / 批量变形不播） */
const { isFresh: isFreshTag } = useListAppendAnimation(() =>
  multiTags.value.map(item => tagKey(item))
);

/** 滚动与可视区域定位 */
const {
  tabDom,
  scrollbarDom,
  isShowArrow,
  dynamicTagView,
  handleScroll,
  handleWheel
} = useTagScroll({ route, multiTags, instance, translateX, isScrolling });

/** 标签增删、右键/下拉菜单 */
const {
  dynamicRouteTag,
  deleteMenu,
  handleCommand,
  selectTag,
  showMenuModel,
  openMenu,
  tagOnClick,
  refreshRoute
} = useTagActions({
  route,
  router,
  visible,
  multiTags,
  tagsViews,
  buttonTop,
  buttonLeft,
  currentSelect,
  contentMaximized,
  closeMenu,
  onContentFullScreen,
  dynamicTagView,
  containerDom
});

/** 拖拽排序：固定页签不参与拖拽，排序结果写回 multiTags */
useTagDrag({ tabDom, refresh: dynamicTagView });

onClickOutside(contextmenuRef, closeMenu, {
  detectIframe: true
});

watch(route, () => {
  activeIndex.value = -1;
  dynamicTagView();
});

// 非菜单导航（前进/后退、页面内链接）新增/关闭页签时不会触发 changLayoutRoute：
// 「更多」下拉的关闭类禁用态必须随页签数量重算，否则会一直停留在单页签的禁用态
watch(
  () => multiTags.value.length,
  () => showMenuModel(route.fullPath)
);

/**
 * 「更多」下拉展开时以当前路由重算：菜单项状态与右键菜单共用一份 tagsViews，
 * 右键过其它页签后直接展开下拉，禁用态会指向被右键的页签而非当前路由。
 */
function onMoreMenuVisible(opened: boolean) {
  if (opened) syncMoreMenuForRoute(showMenuModel, route);
}

onMounted(() => {
  if (!instance) return;

  // 根据当前路由初始化操作标签页的禁用状态
  showMenuModel(route.fullPath);

  // 触发隐藏标签页（载荷为 hideTabs 布尔开关，与 mitt 事件类型一致）
  emitter.on("tagViewsChange", key => {
    if (hideTags.value === key) return;
    hideTags.value = key;
  });

  // 改变标签风格
  emitter.on("tagViewsTagsStyle", key => {
    tagsStyle.value = key;
  });

  //  接收侧边栏切换传递过来的参数
  emitter.on("changLayoutRoute", indexPath => {
    dynamicRouteTag(indexPath);
    setTimeout(() => {
      showMenuModel(indexPath);
    });
  });

  useResizeObserver(scrollbarDom, dynamicTagView);
  delay().then(() => dynamicTagView());
});

onBeforeUnmount(() => {
  // 解绑`tagViewsChange`、`tagViewsTagsStyle`、`changLayoutRoute`公共事件，防止多次触发
  emitter.off("tagViewsChange");
  emitter.off("tagViewsTagsStyle");
  emitter.off("changLayoutRoute");
});
</script>

<template>
  <div v-if="!hideTags" ref="containerDom" class="tags-view">
    <span v-show="isShowArrow" class="arrow-left">
      <IconifyIconOffline
        :icon="ArrowLeftSLine"
        role="button"
        tabindex="0"
        :aria-label="transformI18n('buttons.scrollLeft')"
        @click="handleScroll(200)"
        @keydown.enter.prevent="handleScroll(200)"
        @keydown.space.prevent="handleScroll(200)"
      />
    </span>
    <div
      ref="scrollbarDom"
      class="scroll-container"
      :class="[
        tagsStyle === 'chrome' && 'chrome-scroll-container',
        tagsStyle === 'plain' && 'plain-scroll-container'
      ]"
      @wheel.prevent="tagsWheelSwitch && handleWheel($event)"
    >
      <div
        ref="tabDom"
        class="tab select-none"
        role="tablist"
        :style="getTabStyle"
      >
        <div
          v-for="(item, index) in multiTags"
          :ref="'dynamic' + index"
          :key="tagKey(item)"
          role="tab"
          tabindex="0"
          :aria-selected="linkIsActive(item) ? 'true' : 'false'"
          :aria-label="transformI18n(item.meta?.title ?? '')"
          :class="[
            'scroll-item is-closable',
            'group',
            linkIsActive(item),
            tagsStyle === 'chrome' && 'chrome-item',
            isFixedTag(item) && 'fixed-tag',
            isFreshTag(tagKey(item)) && 'list-item-enter'
          ]"
          @contextmenu.prevent="openMenu(item, $event)"
          @mousedown.middle.prevent="
            middleClickClose && !isFixedTag(item) && deleteMenu(item)
          "
          @mouseenter.prevent="onMouseenter(index)"
          @mouseleave.prevent="onMouseleave(index)"
          @click="tagOnClick(item)"
          @keydown.enter.prevent="tagOnClick(item)"
          @keydown.space.prevent="tagOnClick(item)"
          @keydown.delete.prevent="closeTagByKeyboard(item, index)"
        >
          <template v-if="tagsStyle !== 'chrome'">
            <span
              v-if="tagsShowIcon && item.meta?.icon"
              class="tag-icon group-hover:animate-scale-bounce"
              aria-hidden="true"
            >
              <component :is="useRenderIcon(toRaw(item.meta.icon))" />
            </span>
            <span class="tag-title dark:text-fg! dark:hover:text-primary!">
              {{ transformI18n(item.meta?.title ?? "") }}
            </span>
            <span
              v-if="
                isFixedTag(item)
                  ? false
                  : iconIsActive(item, index) ||
                    (index === activeIndex && index !== 0)
              "
              class="el-icon-close"
              :aria-label="transformI18n('buttons.close')"
              aria-hidden="true"
              @click.stop="deleteMenu(item)"
            >
              <IconifyIconOffline :icon="Close" />
            </span>
            <span
              v-if="tagsStyle !== 'card' && tagsStyle !== 'plain'"
              :ref="'schedule' + index"
              :class="[scheduleIsActive(item)]"
            />
          </template>
          <div v-else class="chrome-tab">
            <span
              v-if="index !== 0 && index !== activeIndex"
              class="chrome-tab-divider bg-border-light dark:bg-fill"
            />
            <div class="chrome-tab__bg">
              <TagChrome />
            </div>
            <span
              v-if="tagsShowIcon && item.meta?.icon"
              class="tag-icon group-hover:animate-scale-bounce"
              aria-hidden="true"
            >
              <component :is="useRenderIcon(toRaw(item.meta.icon))" />
            </span>
            <span class="tag-title">
              {{ transformI18n(item.meta?.title ?? "") }}
            </span>
            <span
              v-if="isFixedTag(item) ? false : index !== 0"
              class="chrome-close-btn"
              :aria-label="transformI18n('buttons.close')"
              aria-hidden="true"
              @click.stop="deleteMenu(item)"
            >
              <IconifyIconOffline :icon="Close" />
            </span>
          </div>
        </div>
      </div>
    </div>
    <span v-show="isShowArrow" class="arrow-right">
      <IconifyIconOffline
        :icon="ArrowRightSLine"
        role="button"
        tabindex="0"
        :aria-label="transformI18n('buttons.scrollRight')"
        @click="handleScroll(-200)"
        @keydown.enter.prevent="handleScroll(-200)"
        @keydown.space.prevent="handleScroll(-200)"
      />
    </span>
    <!-- 刷新当前页按钮（与右键菜单「刷新」同口径） -->
    <span
      v-if="tagsShowRefresh"
      class="tags-refresh hover:[&>svg]:animate-scale-bounce"
      role="button"
      tabindex="0"
      :title="transformI18n('buttons.reload')"
      :aria-label="transformI18n('buttons.reload')"
      @click="refreshRoute"
      @keydown.enter.prevent="refreshRoute"
      @keydown.space.prevent="refreshRoute"
    >
      <IconifyIconOffline
        :icon="RefreshRight"
        class="dark:text-(--el-color-white)"
      />
    </span>
    <!-- 内容区最大化 / 还原（与右键菜单同口径：隐藏顶栏与侧栏、保留页签条作为还原入口） -->
    <span
      v-if="showMaximizeButton"
      class="tags-refresh tags-maximize hover:[&>svg]:animate-scale-bounce"
      role="button"
      tabindex="0"
      :title="
        transformI18n(
          maximizeOn ? 'buttons.restoreMaximize' : 'buttons.maximize'
        )
      "
      :aria-label="
        transformI18n(
          maximizeOn ? 'buttons.restoreMaximize' : 'buttons.maximize'
        )
      "
      @click="onContentFullScreen"
      @keydown.enter.prevent="onContentFullScreen"
      @keydown.space.prevent="onContentFullScreen"
    >
      <IconifyIconOffline
        :icon="maximizeOn ? ExitFullscreen : Fullscreen"
        class="dark:text-(--el-color-white)"
      />
    </span>
    <!-- 右键菜单按钮 -->
    <transition name="el-zoom-in-top">
      <ul
        v-show="visible"
        ref="contextmenuRef"
        :style="getContextMenuStyle"
        class="contextmenu"
      >
        <div
          v-for="(item, key) in tagsViews"
          :key="key"
          class="flex items-center"
        >
          <li v-if="item.show" @click="selectTag(key, item)">
            <IconifyIconOffline :icon="item.icon" />
            {{ transformI18n(item.text) }}
          </li>
        </div>
      </ul>
    </transition>
    <!-- 右侧功能按钮（更多：页签批量操作） -->
    <el-dropdown
      v-if="tagsShowMore"
      trigger="click"
      placement="bottom-end"
      @command="handleCommand"
      @visible-change="onMoreMenuVisible"
    >
      <span class="arrow-down" :aria-label="transformI18n('layout.more')">
        <IconifyIconOffline
          :icon="ArrowDown"
          class="dark:text-(--el-color-white)"
        />
      </span>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item
            v-for="(item, key) in tagsViews"
            :key="key"
            :command="{ key, item }"
            :divided="item.divided"
            :disabled="item.disabled"
          >
            <IconifyIconOffline :icon="item.icon" />
            {{ transformI18n(item.text) }}
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<style lang="scss" scoped>
@import url("./index.scss");
</style>
