/**
 * DOM 相关工具：元素可见区、滚动条宽度、是否需要滚动条、布局滚动容器。
 *
 * 布局滚动容器
 * 选择器换成本项目内容区的实际节点（固定头部模式下由 el-scrollbar 承载滚动，
 * 见 `layout/components/lay-content/index.vue`）。
 */

/** 布局内容区滚动容器选择器（el-scrollbar 的滚动代理节点） */
export const LAYOUT_SCROLL_SELECTOR = ".app-main .el-scrollbar__wrap";

export interface VisibleDomRect {
  bottom: number;
  height: number;
  left: number;
  right: number;
  top: number;
  width: number;
}

const EMPTY_RECT: VisibleDomRect = {
  bottom: 0,
  height: 0,
  left: 0,
  right: 0,
  top: 0,
  width: 0
};

/**
 * 获取元素与视口相交的可见区域（完全不可见时返回全零矩形）。
 */
export function getElementVisibleRect(
  element?: HTMLElement | null
): VisibleDomRect {
  if (!element) {
    return EMPTY_RECT;
  }
  const rect = element.getBoundingClientRect();
  const viewHeight = Math.max(
    document.documentElement.clientHeight,
    window.innerHeight
  );
  const viewWidth = Math.max(
    document.documentElement.clientWidth,
    window.innerWidth
  );

  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, viewHeight);
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, viewWidth);

  if (top >= viewHeight || bottom <= 0 || left >= viewWidth || right <= 0) {
    return EMPTY_RECT;
  }

  return {
    bottom,
    height: Math.max(0, bottom - top),
    left,
    right,
    top,
    width: Math.max(0, right - left)
  };
}

/**
 * 实测浏览器滚动条宽度（含 0，如 macOS 覆盖式滚动条）。
 */
export function getScrollbarWidth(): number {
  const scrollDiv = document.createElement("div");
  scrollDiv.style.visibility = "hidden";
  scrollDiv.style.overflow = "scroll";
  scrollDiv.style.position = "absolute";
  scrollDiv.style.top = "-9999px";
  document.body.append(scrollDiv);

  const innerDiv = document.createElement("div");
  scrollDiv.append(innerDiv);

  const scrollbarWidth = scrollDiv.offsetWidth - innerDiv.offsetWidth;

  scrollDiv.remove();
  return scrollbarWidth;
}

/** 布局内容区滚动容器（缺省为 null，调用方自行兜底到 body） */
export function getLayoutScrollElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>(LAYOUT_SCROLL_SELECTOR);
}

/**
 * `overflow-y` 取值是否允许滚动：`hidden` / `clip` 会裁切内容且不产生滚动条，
 * 其余取值（`scroll` / `auto` / `overlay`，以及 `visible`——溢出交给视口滚动）都可能出滚动条。
 */
function overflowAllowsScroll(overflowY: string): boolean {
  return overflowY !== "hidden" && overflowY !== "clip";
}

function elementNeedsScrollbar(element: HTMLElement): boolean {
  const overflowY = window.getComputedStyle(element).overflowY;
  if (!overflowAllowsScroll(overflowY)) {
    return false;
  }
  return element.scrollHeight > element.clientHeight;
}

/**
 * 文档层是否出滚动条：`html` 的 `overflow-y` 为 `visible` 时滚动条由 `body`
 * 的 `overflow-y` 决定（CSS 传播规则），因此先取实际生效的那个。
 */
function documentNeedsScrollbar(): boolean {
  const htmlOverflowY = window.getComputedStyle(
    document.documentElement
  ).overflowY;
  const overflowY =
    htmlOverflowY && htmlOverflowY !== "visible"
      ? htmlOverflowY
      : window.getComputedStyle(document.body).overflowY;
  if (!overflowAllowsScroll(overflowY)) {
    return false;
  }
  return document.documentElement.scrollHeight > window.innerHeight;
}

/**
 * 判断目标（缺省为文档）当前是否需要显示滚动条。
 *
 * 目标为文档时先按生效的 `overflow-y` 判定页面是否可滚动：设为 `hidden` / `clip`
 * 的页面即使内容高度超出视口，也不会出现滚动条（旧实现两个分支返回同一表达式，
 * 溢出判断形同虚设）。
 */
export function needsScrollbar(target?: HTMLElement | null): boolean {
  if (target) {
    return elementNeedsScrollbar(target);
  }
  return documentNeedsScrollbar();
}
