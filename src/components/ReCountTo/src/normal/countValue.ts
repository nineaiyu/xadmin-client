import type { CountParams } from "./countTypes";

/** 缓动求值：显式传入 `transition`（TransitionPresets 形态，入参为 0→1 进度）时优先于 easingFn，使调用方可直接复用 vueuse 预设 */
function ease(
  t: number,
  b: number,
  c: number,
  d: number,
  { transition, easingFn }: CountParams
): number {
  if (transition) {
    return b + c * transition(t / d);
  }
  return easingFn(t, b, c, d);
}

/**
 * 某一帧的显示值：从 from 出发按进度向 endVal 推进，始终不越过 endVal。
 *
 * countdown = 倒数（起点大于终值）。进度已到时长（含时长为 0 的「跳过动画」）
 * 时直接取终值——此时进度与时长之比无意义，不能再参与插值。
 */
export function nextPrintValue(
  progress: number,
  from: number,
  duration: number,
  countdown: boolean,
  params: CountParams
): number {
  const { endVal, useEasing, transition } = params;
  /** 起点到终值的有向距离 */
  const span = endVal - from;
  let value: number;
  if (progress >= duration) {
    value = endVal;
  } else if (useEasing || transition) {
    // 缓动的两种入参形态保持原样：自定义 easingFn 不一定遵循 b + c·f(t/d)
    value = countdown
      ? from - ease(progress, 0, -span, duration, params)
      : ease(progress, from, span, duration, params);
  } else {
    // 线性：span 带方向（倒数为负），按进度占比等距推进
    value = from + span * (progress / duration);
  }
  return countdown ? Math.max(endVal, value) : Math.min(endVal, value);
}
