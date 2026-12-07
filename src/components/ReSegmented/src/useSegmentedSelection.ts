import { computed, ref, toRef } from "vue";
import { isNumber } from "@pureadmin/utils";
import type { OptionsType } from "./type";

/** 选中 / 悬停逻辑读取的组件参数（即组件 props 的子集） */
export interface SelectionSource {
  modelValue: string | number | boolean;
  defaultValue: string | number | boolean;
  disabled: boolean;
}

/** 一次选中变更的载荷：下标与所在选项 */
export interface SegmentChange {
  index: number;
  option: OptionsType;
}

/** 选中逻辑向组件回报的事件 */
export interface SelectionEvents {
  onUpdate: (index: number) => void;
  onChange: (change: SegmentChange) => void;
}

/**
 * 分段控制器的选中与悬停逻辑。
 *
 * 选中下标：数字 modelValue 为受控（跟随父组件回写）；否则回落数字 defaultValue；
 * 再否则恒为 0。只有受控形态才回写 update:modelValue。
 */
export function useSegmentedSelection(
  source: SelectionSource,
  events: SelectionEvents
) {
  /** 正被悬停的选项下标（-1 = 无） */
  const curMouseActive = ref(-1);
  /** 悬停时的浮起底色（空串 = 不浮起） */
  const segmentedItembg = ref("");
  const curIndex = isNumber(source.modelValue)
    ? toRef(source, "modelValue")
    : isNumber(source.defaultValue)
      ? ref(computed(() => source.defaultValue))
      : ref(0);

  function handleChange({ option, index }: SegmentChange) {
    if (source.disabled || option.disabled) return;
    // 不再阻止默认行为：选中语义交由原生 radio 维护（键盘方向键/读屏可用），
    // 组件视觉选中态仍由 curIndex 驱动
    if (isNumber(source.modelValue)) {
      events.onUpdate(index);
    }
    segmentedItembg.value = "";
    events.onChange({ index, option });
  }

  function handleMouseenter({ option, index }: SegmentChange, event: Event) {
    if (source.disabled) return;
    event.preventDefault();
    curMouseActive.value = index;
    // 当前选中项与禁用项不浮起底色，只（对可用项）提亮文字
    if (option.disabled || curIndex.value === index) {
      segmentedItembg.value = "";
    } else {
      segmentedItembg.value = "hsl(var(--fg) / 6%)";
    }
  }

  function handleMouseleave(event: Event) {
    if (source.disabled) return;
    event.preventDefault();
    curMouseActive.value = -1;
  }

  return {
    curIndex,
    curMouseActive,
    segmentedItembg,
    handleChange,
    handleMouseenter,
    handleMouseleave
  };
}
