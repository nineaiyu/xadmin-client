import { computed, ref, watch, type Ref } from "vue";
import { useGlobal } from "@pureadmin/utils";
import { useAppStoreHook } from "@/store/modules/app";
import { useConfigureStorage } from "@/layout/components/lay-setting/hooks/useConfigureStorage";
import { useSidebarResize } from "./useSidebarResize";
import { useSidebarPinned } from "./useSidebarPinned";
import { useSidebarHoverExpand } from "./useSidebarHoverExpand";

/**
 * 侧栏交互控件（与菜单数据无关的部分）：手风琴偏好、底部折叠按钮、钉住按钮、
 * 拖拽调宽、折叠态悬停临时展开与「悬停驱动折叠按钮显隐」。
 * 菜单数据装配见 useSidebarMenuStack。
 */
export function useSidebarControls(options: {
  /** 菜单折叠态（isCollapse） */
  collapsed: Ref<boolean>;
  /** 设备类型（mobile 不启用悬停展开 / 拖拽调宽） */
  device: Ref<string>;
  /** 是否「仅当前一级路由子菜单」形态 */
  submenuSidebar: Ref<boolean>;
}) {
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();
  const pureApp = useAppStoreHook();

  /** 侧栏手风琴：同级菜单只展开一项（默认开，等同项目历史行为） */
  const sidebarAccordion = computed(
    () => $storage?.configure?.sidebarAccordion ?? true
  );

  /** 侧栏底部折叠按钮显隐（默认显示） */
  const sidebarCollapseButton = computed(
    () => $storage?.configure?.sidebarCollapseButton ?? true
  );

  /** 侧栏「钉住」按钮（设置面板 →「钉住按钮」，默认关；实现见 hooks/useSidebarPinned） */
  const { sidebarFixedButton, pinnedExpanded, toggleFixedExpand } =
    useSidebarPinned({
      expandOnHover: () => $storage?.configure?.sidebarExpandOnHover ?? true,
      fixedButton: () => $storage?.configure?.sidebarFixedButton ?? false,
      saveExpandOnHover: value =>
        storageConfigureChange("sidebarExpandOnHover", value),
      toggleSideBar: (value, mode) => pureApp.toggleSideBar(value, mode)
    });

  /** 侧栏根节点（折叠态悬停展开的检测锚点，模板 ref） */
  const sidebarRootRef = ref<HTMLElement>();

  /** 拖拽调宽：实现见 hooks/useSidebarResize（越界态视觉反馈 + 松开才落库） */
  const {
    draggable: sidebarDraggable,
    resizing,
    resizeOutOfRange,
    startResize
  } = useSidebarResize(
    () =>
      ($storage?.configure?.sidebarDraggable ?? false) &&
      !options.collapsed.value &&
      options.device.value !== "mobile"
  );

  /** 折叠态悬停临时展开（设置面板 →「侧栏悬停展开」，默认开） */
  const { sidebarHovered, hoverExpanded, menuCollapse, collapseShowTitle } =
    useSidebarHoverExpand({
      rootRef: sidebarRootRef,
      collapsed: options.collapsed,
      device: options.device,
      expandOnHover: () => $storage?.configure?.sidebarExpandOnHover ?? true,
      submenuSidebar: options.submenuSidebar,
      collapsedShowTitle: () =>
        $storage?.configure?.sidebarCollapsedShowTitle ?? false
    });

  /** 悬停进入 / 离开：驱动折叠按钮显隐 */
  const isShow = ref(false);
  watch(sidebarHovered, inside => {
    isShow.value = inside;
  });

  return {
    sidebarAccordion,
    sidebarCollapseButton,
    sidebarFixedButton,
    pinnedExpanded,
    toggleFixedExpand,
    sidebarRootRef,
    sidebarDraggable,
    resizing,
    resizeOutOfRange,
    startResize,
    hoverExpanded,
    menuCollapse,
    collapseShowTitle,
    isShow
  };
}
