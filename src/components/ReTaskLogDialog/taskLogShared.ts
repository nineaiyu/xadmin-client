/**
 * 任务日志数据源的共享件：状态类型、通道句柄与计时器 / 连接的收尾动作。
 * 数据源由两条通道驱动（WS 增量推送 → 失败降级 HTTP offset 轮询），
 * 两条通道读写同一份状态，各通道的实现见 taskLogFeed / taskLogSocket / taskLogPolling。
 */

export type TaskLogStatus =
  | "connecting"
  | "streaming"
  | "polling"
  | "finished"
  | "unauthorized"
  | "forbidden"
  | "failed";

/** 通道句柄：WS 实例的最小面（测试可注入替身） */
export type SocketLike = {
  close: () => void;
  addEventListener?: (
    type: string,
    cb: (event: { code?: number }) => void
  ) => void;
};

/** 数据源的运行时状态 */
export interface FeedState {
  /** 下一次取数的起始偏移（随已读到的帧推进） */
  offset: number;
  /** 已停止：停止后迟到的帧 / 断开事件 / 取数结果都不再生效 */
  stopped: boolean;
  /** 已读到结束帧 */
  finished: boolean;
  /** 轮询进行中（防重复起轮） */
  polling: boolean;
  socket: SocketLike | null;
  pollTimer: ReturnType<typeof setTimeout> | null;
  /** 连接假活判定计时器（每来一帧重新计时） */
  idleTimer: ReturnType<typeof setTimeout> | null;
}

export function createFeedState(): FeedState {
  return {
    offset: 0,
    stopped: false,
    finished: false,
    polling: false,
    socket: null,
    pollTimer: null,
    idleTimer: null
  };
}

export function clearTimers(state: FeedState) {
  if (state.pollTimer) clearTimeout(state.pollTimer);
  if (state.idleTimer) clearTimeout(state.idleTimer);
  state.pollTimer = null;
  state.idleTimer = null;
}

/** 断开当前通道：清计时器、关闭连接并丢弃句柄 */
export function closeSocket(state: FeedState) {
  clearTimers(state);
  state.socket?.close();
  state.socket = null;
}

/** 放弃当前通道（连接已断开）：只清计时器并丢弃句柄，不再调用 close */
export function dropSocket(state: FeedState) {
  clearTimers(state);
  state.socket = null;
}
