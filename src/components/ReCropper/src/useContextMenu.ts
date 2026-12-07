import type { Component, Ref } from "vue";
import { useEventListener } from "@vueuse/core";
import { useTippy } from "vue-tippy";

/**
 * 右键菜单：每次右键在鼠标点新建一份浮层，先回收上一份（tippy 浮层与 popper
 * DOM 不自动销毁）；isClose 开启时，点击裁剪区即销毁菜单。
 */
export function useContextMenu({
  anchor,
  content,
  closeOnClick
}: {
  /** 浮层锚点（模板最外层容器，非 img） */
  anchor: Ref<ElRef<HTMLDivElement> | undefined>;
  /** 浮层内容（工具栏组件） */
  content: Component;
  closeOnClick: () => boolean;
}) {
  /** 当前菜单的销毁器 */
  let menuTippyDestroy: (() => void) | null = null;
  let menuClickBound = false;

  function onContextmenu(event: MouseEvent) {
    event.preventDefault();

    // 每次右键先回收上一份实例（tippy 浮层与 popper DOM 不自动销毁）
    menuTippyDestroy?.();
    const { show, setProps, destroy, state } = useTippy(anchor, {
      content,
      arrow: false,
      theme: "light",
      trigger: "manual",
      interactive: true,
      appendTo: "parent",
      placement: "bottom-end"
    });

    // 浮层贴着鼠标点出现：以点击坐标为零尺寸的参考区域
    setProps({
      getReferenceClientRect: () => ({
        width: 0,
        height: 0,
        top: event.clientY,
        bottom: event.clientY,
        left: event.clientX,
        right: event.clientX
      })
    });

    show();
    menuTippyDestroy = destroy;

    if (closeOnClick()) {
      if (!state.value.isShown && !state.value.isVisible) return;
      // 只注册一次：事件内重复注册会让监听器随右键次数线性增长
      if (!menuClickBound) {
        menuClickBound = true;
        useEventListener(anchor, "click", destroy);
      }
    }
  }

  /** 销毁当前菜单（卸载时） */
  function destroy() {
    menuTippyDestroy?.();
    menuTippyDestroy = null;
  }

  return { onContextmenu, destroy };
}
