import { computed, nextTick, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { isAllEmpty, useGlobal } from "@pureadmin/utils";
import { transformI18n } from "@/plugins/i18n";
import {
  useMenuScrollActive,
  type ScrollbarExpose
} from "./useMenuScrollActive";
import { useSidebarMenu } from "./useSidebarMenu";
import { useSidebarNarrow } from "./useSidebarNarrow";
import { useSplitSidebar } from "./useSplitSidebar";
import { hasNavbarLogo, isTwoColumnSidebar } from "./layoutModes";
import { resolveBrandVisible } from "./logoPreferences";

/**
 * 侧栏菜单数据装配：整树 / 切割形态（仅当前一级子菜单）、双列窄列与主列数据、
 * 品牌位可见性、激活项滚入可视区。交互控件见 useSidebarControls。
 */
export function useSidebarMenuStack(menuSelect: (path: string) => void) {
  const route = useRoute();
  const { $storage } = useGlobal<GlobalPropertiesApi>();

  /** 菜单高亮项：路由声明的 activePath 优先，回落当前路径 */
  const defaultActive = computed(() =>
    !isAllEmpty(route.meta?.activePath) ? route.meta.activePath : route.path
  );

  /** 侧栏语义模式 + 切割形态（口径见 useSplitSidebar，与外壳守卫同一来源） */
  const { sidebarMode, splitActive, splitMenus, narrowSubmenuMode } =
    useSplitSidebar(defaultActive);
  /** 双列侧栏（一级窄列 + 二级展开列） */
  const twoColumn = computed(() => isTwoColumnSidebar(sidebarMode.value));

  /**
   * 侧栏品牌位可见性：Logo 归顶栏的布局（混合 / 侧边导航）不在侧栏重复渲染，
   * 顶栏被配置隐藏时回落侧栏，避免品牌位整体消失；内容显隐见 resolveBrandVisible。
   */
  const sidebarLogoVisible = computed(
    () =>
      resolveBrandVisible($storage?.configure) &&
      (!hasNavbarLogo(sidebarMode.value) ||
        ($storage?.configure?.headerHidden ?? false))
  );
  /** 侧栏只显示「当前一级路由的子菜单」（一级导航在顶栏 / 窄列；受「导航切割」控制） */
  const submenuSidebar = splitActive;

  /** 菜单数据装配（整树 / 二级列 + 一级高亮），实现见 hooks/useSidebarMenu */
  const { menuData, loading, empty, topLevelActive } = useSidebarMenu(
    submenuSidebar,
    defaultActive,
    menuSelect
  );

  /** 激活项滚入可视区（长菜单下进入深层路由时保持高亮项可见） */
  const mainScrollbarRef = ref<ScrollbarExpose>();
  const { scrollToActive } = useMenuScrollActive(mainScrollbarRef, [
    () => defaultActive.value,
    () => menuData.value
  ]);

  /** 双列窄列的数据与交互（窄列菜单装配 + 混合双列的悬停联动），见 hooks/useSidebarNarrow */
  const narrow = useSidebarNarrow(
    sidebarMode,
    narrowSubmenuMode,
    splitMenus,
    defaultActive,
    topLevelActive,
    menuData
  );
  const { topMenuData, narrowMenuData } = narrow;

  /** 双列次级列的分区标题：当前激活的一级菜单 */
  const activeTopMenu = computed(() => {
    const path = topLevelActive.value;
    return (
      [...topMenuData.value, ...narrowMenuData.value].find(
        item => item.path === path
      ) ?? null
    );
  });
  const activeTopMenuTitle = computed(() =>
    transformI18n(activeTopMenu.value?.meta?.title ?? "")
  );
  const activeTopMenuIcon = computed(
    () => activeTopMenu.value?.meta?.icon ?? ""
  );

  /** 子菜单展开后重算滚动定位：展开事件即「激活项首次渲染」信号（hook 内自有重试校正） */
  function handleMenuOpen() {
    nextTick(scrollToActive);
  }

  onMounted(() => {
    scrollToActive();
  });

  return {
    defaultActive,
    submenuSidebar,
    twoColumn,
    sidebarLogoVisible,
    loading,
    empty,
    ...narrow,
    activeTopMenuTitle,
    activeTopMenuIcon,
    mainScrollbarRef,
    handleMenuOpen
  };
}
