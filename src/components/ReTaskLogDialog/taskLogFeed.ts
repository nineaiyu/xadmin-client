import {
  MessageAction,
  isOutboundMessage,
  type TaskLogPayload
} from "@/utils/websocket/protocol";
import type { TaskLogChunk } from "@/api/task/task";
import { createPollLoop } from "./taskLogPolling";
import {
  closeSocket,
  createFeedState,
  dropSocket,
  type SocketLike,
  type TaskLogStatus
} from "./taskLogShared";
import {
  createDefaultSocket,
  deniedStatusOf,
  type SocketHandlers
} from "./taskLogSocket";

/**
 * 任务日志数据源：优先 WebSocket 增量推送，失败即降级 HTTP offset 轮询。
 *
 * 后端两条通道读的是同一份日志文件（`task/utils/task_log.py`），
 * HTTP `GET /api/task/executions/<pk>/log?offset=` 是 WS 的等价兜底：
 * - WS 鉴权失败（4401 未登录 / 4403 无权）不是「暂无输出」，直接给终态；
 * - 代理不支持升级、连接被重置、服务端异常断开等（1006 等）降级轮询；
 * - 超过 PUSH_TIMEOUT 没有任何帧（连接假活）同样降级，避免永久转圈。
 *
 * 三块实现各归其位：建连与断开分流 taskLogSocket、HTTP 轮询 taskLogPolling、
 * 两条通道共用的状态与收尾动作 taskLogShared；本文件只做编排。
 */

export type { TaskLogStatus };

export type { TaskLogChunk };

/** 连接假活判定：服务端空转最长 15s 一帧，超过该时长仍无输出即降级 */
export const PUSH_TIMEOUT = 20_000;
/** 轮询间隔：与后端 WS 基础推送间隔一致 */
export const POLL_INTERVAL = 2_000;

export type TaskLogFeedOptions = {
  url: string;
  fetchChunk: (offset: number) => Promise<TaskLogChunk>;
  onChunk: (chunk: TaskLogChunk) => void;
  onStatus: (status: TaskLogStatus, detail?: string) => void;
  /** 测试注入：默认建真实 WS 并监听 close 事件码 */
  createSocket?: (url: string, handlers: SocketHandlers) => SocketLike;
  pollInterval?: number;
  pushTimeout?: number;
};

export type TaskLogFeed = {
  start: () => void;
  stop: () => void;
  /** 失败态重试：从当前偏移继续轮询（已收到内容不丢） */
  retry: () => void;
};

export function createTaskLogFeed(options: TaskLogFeedOptions): TaskLogFeed {
  const {
    url,
    fetchChunk,
    onChunk,
    onStatus,
    createSocket = createDefaultSocket,
    pollInterval = POLL_INTERVAL,
    pushTimeout = PUSH_TIMEOUT
  } = options;
  const state = createFeedState();

  /** 应用一块日志：推进偏移并派发内容；结束帧收尾 */
  const applyChunk = (chunk: TaskLogChunk) => {
    state.offset = chunk.offset ?? state.offset;
    if (chunk.content) onChunk(chunk);
    if (chunk.finished) {
      state.finished = true;
      closeSocket(state);
      onStatus("finished");
    }
  };

  const { startPolling } = createPollLoop({
    state,
    fetchChunk,
    applyChunk,
    onStatus,
    pollInterval
  });

  /** 连接假活兜底：超过 pushTimeout 没有任何帧即断开并降级轮询 */
  const armIdleTimer = () => {
    if (state.idleTimer) clearTimeout(state.idleTimer);
    state.idleTimer = setTimeout(() => {
      // 服务端 close 回调会再触发一次，由轮询的幂等性兜住
      state.socket?.close();
      state.socket = null;
      void startPolling();
    }, pushTimeout);
  };

  /** 断开分流：鉴权失败给终态；其余异常断开降级轮询 */
  const handleClose = (code?: number) => {
    if (state.stopped || state.finished) return;
    const denied = deniedStatusOf(code);
    if (denied) {
      state.stopped = true;
      dropSocket(state);
      onStatus(denied);
      return;
    }
    // 正常收尾（服务端推完主动断开）由 finished 分支处理；这里只兜底异常断开
    state.socket = null;
    void startPolling();
  };

  const start = () => {
    state.stopped = false;
    onStatus("connecting");
    state.socket = createSocket(url, {
      onMessage: (payload: unknown) => {
        if (!isOutboundMessage<TaskLogPayload>(payload, MessageAction.TASK_LOG))
          return;
        const data = payload.data;
        if (!data) return;
        armIdleTimer();
        applyChunk(data);
        // 帧已到但还没结束：标记为实时流式（finished 分支会再覆盖为 finished）
        if (!state.finished && !state.stopped) onStatus("streaming");
      },
      onClose: handleClose
    });
    armIdleTimer();
  };

  const stop = () => {
    state.stopped = true;
    closeSocket(state);
  };

  const retry = () => {
    if (state.stopped || state.finished) return;
    state.polling = false;
    void startPolling();
  };

  return { start, stop, retry };
}
