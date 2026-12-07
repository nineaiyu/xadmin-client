import { nextTick, onBeforeUnmount, ref } from "vue";
import { computeScrollTranslate, computeTagView } from "./tagScrollMath";
import { createSmoothScroller, findActiveTagIndex } from "./tagScrollDriver";
import type { useTags } from "../../../hooks/useTag";

/** useTags 中滚动/视口所需的上下文切片 */
type TagScrollContext = Pick<
  ReturnType<typeof useTags>,
  "route" | "multiTags" | "instance" | "translateX" | "isScrolling"
>;

/**
 * 标签页导航的滚动与可视区域定位逻辑：几何计算见 tagScrollMath.ts，激活标签匹配与
 * 按帧平滑滚动见 tagScrollDriver.ts（均为纯逻辑，便于单测）。
 */
export function useTagScroll(ctx: TagScrollContext) {
  const { route, multiTags, instance, translateX, isScrolling } = ctx;

  const tabDom = ref();
  const scrollbarDom = ref();
  const isShowArrow = ref(false);

  const dynamicTagView = async () => {
    await nextTick();
    moveToView(findActiveTagIndex(route, multiTags.value));
  };

  const moveToView = async (index: number): Promise<void> => {
    await nextTick();
    const refs = instance?.refs as Record<string, HTMLElement[]> | undefined;
    const tabItemEl = refs?.["dynamic" + index]?.[0];
    if (!tabItemEl) return;
    // 标签页导航栏可视长度（不含溢出部分）与已有标签总长度（含溢出部分）
    const scrollbarWidth = scrollbarDom.value
      ? scrollbarDom.value?.offsetWidth
      : 0;
    const tabWidth = tabDom.value ? tabDom.value?.offsetWidth : 0;

    const view = computeTagView({
      translateX: translateX.value,
      tabItemLeft: tabItemEl?.offsetLeft,
      tabItemWidth: tabItemEl?.offsetWidth,
      scrollbarWidth,
      tabWidth
    });
    isShowArrow.value = view.isShowArrow;
    translateX.value = view.translateX;
  };

  const handleScroll = (offset: number): void => {
    const scrollbarWidth = scrollbarDom.value
      ? scrollbarDom.value?.offsetWidth
      : 0;
    const tabWidth = tabDom.value ? tabDom.value.offsetWidth : 0;
    translateX.value = computeScrollTranslate({
      translateX: translateX.value,
      offset,
      scrollbarWidth,
      tabWidth
    });
    isScrolling.value = false;
  };

  const smoothScroll = createSmoothScroller(handleScroll);
  onBeforeUnmount(smoothScroll.cancel);

  const handleWheel = (event: WheelEvent): void => {
    isScrolling.value = true;
    const scrollIntensity = Math.abs(event.deltaX) + Math.abs(event.deltaY);
    let offset: number;
    if (event.deltaX < 0) {
      offset = scrollIntensity > 0 ? scrollIntensity : 100;
    } else {
      offset = scrollIntensity > 0 ? -scrollIntensity : -100;
    }

    smoothScroll.start(offset);
  };

  return {
    tabDom,
    scrollbarDom,
    isShowArrow,
    dynamicTagView,
    handleScroll,
    handleWheel
  };
}
