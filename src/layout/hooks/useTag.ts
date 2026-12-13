import {
  type CSSProperties,
  type ComputedRef,
  getCurrentInstance,
  ref,
  computed
} from "vue";
import { useRoute, useRouter } from "vue-router";
import { $t, transformI18n } from "@/plugins/i18n";
import { useMultiTagsStoreHook } from "@/store/modules/multiTags";
import { useSidebarHidden } from "./useSidebarHidden";
import Close from "~icons/ep/close";
import { createTagsPreferences, createTagsViews } from "./tagViewsConfig";
import { createTagActiveState } from "./tagActiveState";
import { createTagHoverHandlers } from "./tagHoverHandlers";

/** 标签栏状态装配：菜单项/偏好、激活态判定与 hover 动效分别见同目录三个模块 */

export function useTags() {
  const route = useRoute();
  const router = useRouter();
  const instance = getCurrentInstance();
  const { sidebarHidden, toggleMaximize } = useSidebarHidden();
  /** 最大化态对外只读：写入统一走 toggleMaximize / 设置面板 */
  const contentMaximized: ComputedRef<boolean> = sidebarHidden;

  const buttonTop = ref(0);
  const buttonLeft = ref(0);
  const translateX = ref(0);
  const visible = ref(false);
  const activeIndex = ref(-1);
  // 当前右键选中的路由信息
  const currentSelect = ref({});
  const isScrolling = ref(false);

  const { tagsStyle, hideTags } = createTagsPreferences();
  const multiTags = computed(() => useMultiTagsStoreHook().multiTags);

  const tagsViews = createTagsViews(multiTags.value.length);

  const { isFixedTag, iconIsActive, linkIsActive, scheduleIsActive } =
    createTagActiveState(route);

  const getTabStyle = computed((): CSSProperties => {
    return {
      transform: `translateX(${translateX.value}px)`,
      transition: isScrolling.value
        ? "none"
        : "transform var(--duration-slower) var(--ease-standard)"
    };
  });

  const getContextMenuStyle = computed((): CSSProperties => {
    return { left: buttonLeft.value + "px", top: buttonTop.value + "px" };
  });

  const closeMenu = () => {
    visible.value = false;
  };

  const { onMouseenter, onMouseleave } = createTagHoverHandlers({
    instance,
    activeIndex,
    tagsStyle
  });

  function onContentFullScreen() {
    // 与设置面板「隐藏侧栏」同一状态机：两处状态同时确定，避免一侧开关失效
    toggleMaximize();
  }

  return {
    Close,
    route,
    router,
    visible,
    hideTags,
    instance,
    multiTags,
    tagsStyle,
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
    $t,
    closeMenu,
    onMouseenter,
    onMouseleave,
    transformI18n,
    onContentFullScreen
  };
}
