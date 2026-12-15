import { computed, reactive } from "vue";
import { useGlobal } from "@pureadmin/utils";
import { useAppStoreHook } from "@/store/modules/app";
import { useSettingStoreHook } from "@/store/modules/settings";
import type { setType } from "@/layout/types";
import { useSplitSidebar } from "./useSplitSidebar";
import { mixedExtraCollapsed } from "./useNavState";
import {
  hasSidebar,
  headerModeToFixed,
  isFullContent,
  resolveHeaderMode,
  resolveLayoutMode
} from "./layoutModes";

/**
 * 布局外壳的状态派生（纯计算，无副作用）：侧栏可见性、顶栏模式、有效布局模式、
 * 固定头部与 `set` 外壳类名集合。
 *
 * 副作用的归宿：窗口尺寸监听与 body[layout] 同步见 useResponsiveLayout，
 * 偏好改动自动保存见 useLayoutAutoSave——外壳组件只消费本 hook 的派生值。
 */
export function useLayoutShellState() {
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const pureSetting = useSettingStoreHook();

  /** 侧栏隐藏：页签右键「内容全屏」的内存态，或设置面板 →「隐藏侧栏」的持久化开关 */
  const sidebarHidden = computed(
    () =>
      pureSetting.hiddenSideBar || ($storage?.configure?.sidebarHidden ?? false)
  );

  /** 混合布局的「额外收起」：第二列侧栏单独收起（与主折叠共同决定 hideSidebar） */
  const extraCollapsed = computed(() =>
    mixedExtraCollapsed(
      $storage?.layout?.layout,
      $storage?.configure?.sidebarExtraCollapse
    )
  );

  /** 顶栏模式归一（空值回落历史 headerFixed / headerAutoHide 布尔键），站点配置作兜底 */
  const headerMode = computed(() =>
    resolveHeaderMode(
      $storage?.configure?.headerMode,
      $storage?.configure?.headerFixed ?? pureSetting.fixedHeader,
      $storage?.configure?.headerAutoHide
    )
  );
  const fixedHeader = computed(() => headerModeToFixed(headerMode.value));

  /** CSS 级隐藏顶栏（区别于「非固定」）：隐藏后顶栏整块不渲染，页签条保留 */
  const headerHiddenByConfig = computed(
    () => $storage?.configure?.headerHidden ?? false
  );

  /** 布局语义模式：移动端强制回落竖排（顶栏与双列侧栏在窄屏下不可用） */
  const layoutMode = computed(() =>
    resolveLayoutMode(
      $storage?.layout?.layout,
      useAppStoreHook().device === "mobile"
    )
  );

  /** 切割形态的侧栏可见性（口径见 useSplitSidebar） */
  const { hiddenByEmptySplit } = useSplitSidebar();

  /**
   * 是否渲染侧栏：水平布局与全屏内容不渲染；「顶栏承担一级导航」的混合系布局
   * 在当前一级没有子菜单时也不渲染（无子菜单即隐藏侧栏，否则会留一条空白侧栏）。
   */
  const sidebarVisible = computed(
    () => hasSidebar(layoutMode.value) && !hiddenByEmptySplit.value
  );

  /** 全屏内容模式：不渲染侧栏 / 顶栏 / 页签条 / 页脚，只显示内容主体 */
  const fullContent = computed(() => isFullContent(layoutMode.value));

  // 各字段为 computed ref，reactive 解包后与 setType 对齐
  const set: setType = reactive({
    sidebar: computed(() => useAppStoreHook().sidebar),
    device: computed(() => useAppStoreHook().device),
    fixedHeader: computed(() => fixedHeader.value),
    classes: computed(() => ({
      hideSidebar: !set.sidebar.opened || extraCollapsed.value,
      openSidebar: set.sidebar.opened,
      withoutAnimation: set.sidebar.withoutAnimation,
      mobile: set.device === "mobile"
    })),
    hideTabs: computed(() => $storage?.configure.hideTabs ?? false)
  });

  /**
   * 侧栏不可见时（隐藏侧栏 / 移动端抽屉关闭）用 `inert` 移出 Tab 键序与无障碍树：
   * 移动端关闭态是 `transform` 移出画布（元素仍在 DOM、链接仍可聚焦），
   * 键盘用户会 Tab 到看不见的菜单项上。
   */
  const sidebarInert = computed(
    () =>
      sidebarHidden.value || (set.device === "mobile" && !set.sidebar.opened)
  );

  return {
    sidebarHidden,
    headerMode,
    fixedHeader,
    headerHiddenByConfig,
    layoutMode,
    sidebarVisible,
    fullContent,
    sidebarInert,
    set
  };
}
