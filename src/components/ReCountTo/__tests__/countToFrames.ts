import { nextTick } from "vue";
import { vi } from "vitest";

/** 可控帧队列：requestAnimationFrame 登记的回调由用例手动触发 */
export interface FrameQueue {
  /** 推进最早登记的一帧（timestamp 为该帧的时间戳），并等渲染落地 */
  step: (timestamp: number) => Promise<void>;
  /** 在途帧数（已登记、未取消、未触发的回调） */
  pending: () => number;
}

interface Frame {
  id: number;
  callback: FrameRequestCallback;
}

/** 替换 rAF：避免测试依赖真实时间；取消语义与浏览器一致（按 id 撤回） */
export function stubFrames(): FrameQueue {
  const frames: Frame[] = [];
  let nextId = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextId;
    nextId += 1;
    frames.push({ id, callback: cb });
    return id;
  });
  vi.stubGlobal(
    "cancelAnimationFrame",
    vi.fn((id: number) => {
      const index = frames.findIndex(frame => frame.id === id);
      if (index >= 0) frames.splice(index, 1);
    })
  );
  return {
    step: async timestamp => {
      const frame = frames.shift();
      if (!frame) throw new Error("没有在途的动画帧");
      frame.callback(timestamp);
      await nextTick();
    },
    pending: () => frames.length
  };
}

/** 「减弱动效」偏好的 matchMedia 返回值 */
export const reducedMotion = (): MediaQueryList =>
  ({
    matches: true,
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn()
  }) as MediaQueryList;
