import { reactive } from "vue";
import { nextPrintValue } from "./countValue";
import type {
  CountAnimationEvents,
  CountAnimationState,
  CountSource
} from "./countTypes";

/** 减弱动效偏好：跳过计数动画（时长置 0，直出终值） */
const motionSafeDuration = (duration: number) =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ? 0
    : duration;

/**
 * 数字滚动动画控制器：逐帧取值并格式化为展示文本。
 *
 * @param source   组件 props（每帧按需读取）
 * @param format   取值 → 展示文本
 * @param events   开始 / 落定终值
 */
export function useCountAnimation(
  source: CountSource,
  format: (value: number) => string,
  events: CountAnimationEvents
) {
  const state = reactive<CountAnimationState>({
    localStartVal: source.startVal,
    displayValue: format(source.startVal),
    printVal: null,
    paused: false,
    localDuration: source.duration,
    startTime: null,
    remaining: null,
    rAF: null
  });

  /** 撤回在途的动画帧 */
  const cancel = () => {
    if (state.rAF) cancelAnimationFrame(state.rAF);
  };

  const count = (timestamp: number) => {
    if (!state.startTime) state.startTime = timestamp;
    const progress = timestamp - state.startTime;
    state.remaining = state.localDuration - progress;
    state.printVal = nextPrintValue(
      progress,
      state.localStartVal,
      state.localDuration,
      source.startVal > source.endVal,
      source
    );
    state.displayValue = format(state.printVal);
    if (progress < state.localDuration) {
      state.rAF = requestAnimationFrame(count);
    } else {
      events.onFinished();
    }
  };

  /** 从起点重新开始 */
  const start = () => {
    state.localStartVal = source.startVal;
    state.startTime = null;
    state.localDuration = motionSafeDuration(source.duration);
    state.paused = false;
    cancel();
    state.rAF = requestAnimationFrame(count);
    events.onStarted();
  };

  /** 暂停 / 续播之间切换 */
  const pauseResume = () => {
    if (state.paused) {
      resume();
      state.paused = false;
    } else {
      pause();
      state.paused = true;
    }
  };

  const pause = () => {
    cancel();
  };

  /** 从暂停处继续：在剩余时长内从暂停值走到终值 */
  const resume = () => {
    state.startTime = null;
    state.localDuration = state.remaining ?? 0;
    state.localStartVal = state.printVal ?? 0;
    state.rAF = requestAnimationFrame(count);
  };

  /** 回到起点并撤回在途帧 */
  const reset = () => {
    state.startTime = null;
    cancel();
    state.displayValue = format(source.startVal);
  };

  return { state, start, pauseResume, pause, resume, reset, cancel };
}
