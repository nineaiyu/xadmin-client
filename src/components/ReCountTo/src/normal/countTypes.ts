/** 逐帧求值用到的参数（每次求值时从 props 读取） */
export interface CountParams {
  endVal: number;
  useEasing: boolean;
  transition?: (t: number) => number;
  easingFn: (t: number, b: number, c: number, d: number) => number;
}

/** 动画控制器读取的组件参数（即组件 props 的子集） */
export interface CountSource extends CountParams {
  startVal: number;
  duration: number;
}

/** 动画过程中的可变状态（displayValue 驱动渲染） */
export interface CountAnimationState {
  /** 本段动画的起点：重播取 startVal，续播取暂停时的值 */
  localStartVal: number;
  /** 最近的取值（续播的起点） */
  printVal: number | null;
  /** 展示文本 */
  displayValue: string;
  paused: boolean;
  /** 本段动画时长（减弱动效偏好下为 0） */
  localDuration: number;
  /** 本段动画的首帧时间戳（每段开始时清空） */
  startTime: number | null;
  /** 距本段结束的剩余毫秒数（续播用） */
  remaining: number | null;
  rAF: number | null;
}

/** 动画控制器向组件回报的事件 */
export interface CountAnimationEvents {
  onStarted: () => void;
  /** 落定终值时触发 */
  onFinished: () => void;
}
