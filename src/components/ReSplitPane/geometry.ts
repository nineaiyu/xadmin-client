/** 拖拽位置 → 左/上栏百分比（保留两位小数）；容器尺寸为 0 时返回 null（不可计算） */
export function calcSplitPercent(
  currentPage: number,
  offset: number,
  totalSize: number
): number | null {
  if (!Number.isFinite(totalSize) || totalSize <= 0) return null;
  return Math.floor(((currentPage - offset) / totalSize) * 10000) / 100;
}

/** 百分比是否在双侧最小边界内 */
export function isPercentAllowed(percent: number, minPercent: number): boolean {
  return percent > minPercent && percent < 100 - minPercent;
}

/** 位移阈值（px）：小于该值视为点击而非拖拽 */
const MOVE_THRESHOLD_PX = 2;

/** 指针相对按下点的位移是否已超过阈值（超过即确认为拖拽） */
export function isPastThreshold(
  pageX: number,
  pageY: number,
  downX: number,
  downY: number
): boolean {
  return (
    Math.abs(pageX - downX) >= MOVE_THRESHOLD_PX ||
    Math.abs(pageY - downY) >= MOVE_THRESHOLD_PX
  );
}

/**
 * 元素到页面原点的偏移：沿 offsetParent 链累加，与 pageX / pageY 同一坐标系。
 * vertical 取水平偏移（左右分栏），否则取竖直偏移（上下分栏）。
 */
export function pageOffset(el: HTMLElement, vertical: boolean): number {
  let offset = 0;
  let target: HTMLElement | null = el;
  while (target) {
    offset += vertical ? target.offsetLeft : target.offsetTop;
    target = target.offsetParent as HTMLElement | null;
  }
  return offset;
}

/**
 * 指针页坐标换算为允许范围内的比例；越界或容器尺寸为 0 时返回 null（不可更新）。
 * vertical = 左右分栏（按横向位置与容器宽度换算），否则按纵向。
 */
export function pointerPercent(
  container: HTMLElement,
  pagePos: number,
  vertical: boolean,
  minPercent: number
): number | null {
  const percent = calcSplitPercent(
    pagePos,
    pageOffset(container, vertical),
    vertical ? container.offsetWidth : container.offsetHeight
  );
  return percent !== null && isPercentAllowed(percent, minPercent)
    ? percent
    : null;
}
