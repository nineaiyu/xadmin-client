/**
 * 顶栏自动隐藏的滚动源口径（自 useHeaderAutoHide.ts 下沉，纯函数便于单测）：
 * 哪些滚动事件算「主内容滚动」，以及如何读取滚动位置与内容高度。
 */

/** 只响应主内容容器与窗口：面板 / 下拉等局部滚动与顶栏无关 */
export function isMainScroller(target: EventTarget | null): boolean {
  if (!target || target === document || target === window) return true;
  if (!(target instanceof HTMLElement)) return false;
  if (target === document.documentElement || target === document.body) {
    return true;
  }
  return (
    target.classList.contains("el-scrollbar__wrap") &&
    Boolean(target.closest(".app-main"))
  );
}

/** 滚动位置与内容高度：文档级滚动取窗口，容器滚动取容器自身 */
export function readScroll(target: EventTarget) {
  return target instanceof HTMLElement
    ? { top: target.scrollTop, height: target.scrollHeight }
    : { top: window.scrollY, height: document.body.scrollHeight };
}
