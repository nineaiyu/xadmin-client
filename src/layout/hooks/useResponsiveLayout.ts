import { onBeforeUnmount, onMounted, watch, type Ref } from "vue";
import {
  deviceDetection,
  useGlobal,
  useResizeObserver,
  type ElementRef
} from "@pureadmin/utils";
import { useAppStoreHook } from "@/store/modules/app";
import { BREAKPOINTS } from "@/utils/breakpoints";
import type { LayoutMode } from "./layoutModes";

export interface ResponsiveLayoutOptions {
  /** 外壳根节点（宽度观察的目标容器） */
  appWrapperRef: ElementRef<HTMLDivElement>;
  /** 有效布局模式：变化时同步 body[layout] */
  layoutMode: Ref<LayoutMode>;
}

/**
 * 窗口尺寸自适应 + 运行时布局属性同步：
 *
 * - `body[layout]` 只写运行时属性（CSS 侧 `body[layout=...]` 消费），不动持久化偏好；
 * - 内容区宽度跨越断点时调整设备档与侧栏折叠态（移动端抽屉 / 平板折叠 / 桌面展开）；
 * - 窄屏临时回落竖排，不覆写用户选择的 mix / horizontal（刷新后仍是原偏好）。
 */
export function useResponsiveLayout(options: ResponsiveLayoutOptions) {
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const isMobile = deviceDetection();

  /** 只切换运行时 body 属性（CSS 侧 `body[layout=...]` 消费），不动持久化偏好 */
  function applyLayoutTheme(menuLayout: string) {
    window.document.body.setAttribute("layout", menuLayout);
  }

  /**
   * 有效布局模式 → body[layout]：设备档或偏好变化时 CSS 作用域同步跟随。
   * 移动端强制竖排，但持久化偏好保持不变（窄屏刷新不会把 mix / horizontal 覆盖成 vertical）。
   */
  watch(options.layoutMode, mode => applyLayoutTheme(mode), {
    immediate: true
  });

  function setTheme(menuLayout: string) {
    applyLayoutTheme(menuLayout);
    $storage.layout = {
      layout: `${menuLayout}`,
      theme: $storage.layout?.theme,
      darkMode: $storage.layout?.darkMode,
      sidebarStatus: $storage.layout?.sidebarStatus,
      epThemeColor: $storage.layout?.epThemeColor,
      themeColor: $storage.layout?.themeColor,
      themeMode: $storage.layout?.themeMode
    };
  }

  function toggle(device: string, bool: boolean) {
    useAppStoreHook().toggleDevice(device);
    useAppStoreHook().toggleSideBar(bool, "resize");
  }

  // 判断是否可自动关闭菜单栏
  let isAutoCloseSidebar = true;

  let resizeFrame = 0;
  useResizeObserver(options.appWrapperRef, entries => {
    // observer 在窄/宽边界来回拖动时逐事件触发；合并到每帧一次，避免高频写 store
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => {
      const entry = entries[0];
      const [{ inlineSize: width, blockSize: height }] = entry.borderBoxSize;
      // 视口尺寸无条件同步（SettingStretch 等消费方在移动端也需真实尺寸）；
      // 移动端的自动折叠/布局回落逻辑仍跳过，避免覆写桌面偏好
      useAppStoreHook().setViewportSize({ width, height });
      if (isMobile) return;
      if (width <= BREAKPOINTS.md) {
        // 窄屏临时回落竖排：只改运行时 body 属性，不覆写持久化布局偏好
        //（渲染侧由 resolveLayoutMode 的 mobile 强制回落兜底，无需落库）
        applyLayoutTheme("vertical");
      } else {
        setTheme(useAppStoreHook().layout);
      }
      /** 容器宽度断点（见 src/utils/breakpoints.ts，与 SCSS 侧同源）：
       * 0 < width <= md 隐藏侧边栏；md < width <= lg 折叠；width > lg 展开 */
      if (width > 0 && width <= BREAKPOINTS.md) {
        toggle("mobile", false);
        isAutoCloseSidebar = true;
      } else if (width > BREAKPOINTS.md && width <= BREAKPOINTS.lg) {
        if (isAutoCloseSidebar) {
          toggle("desktop", false);
          isAutoCloseSidebar = false;
        }
      } else if (
        width > BREAKPOINTS.lg &&
        !useAppStoreHook().sidebar.isClickCollapse
      ) {
        // 目标态已是「桌面 + 展开」时跳过：observer 高频触发，重复 toggle 会反复落盘 sidebarStatus
        const { sidebar, device } = useAppStoreHook();
        if (!sidebar.opened || device !== "desktop") toggle("desktop", true);
        isAutoCloseSidebar = true;
      } else {
        // 宽屏 + 用户手动折叠：折叠是既成事实，只补设备档同步，不再写折叠态
        if (useAppStoreHook().device !== "desktop") {
          useAppStoreHook().toggleDevice("desktop");
        }
        isAutoCloseSidebar = false;
      }
    });
  });

  onMounted(() => {
    if (isMobile) toggle("mobile", false);
  });

  onBeforeUnmount(() => cancelAnimationFrame(resizeFrame));
}
