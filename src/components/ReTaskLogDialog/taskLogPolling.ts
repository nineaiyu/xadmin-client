import type { TaskLogChunk } from "@/api/task/task";
import {
  clearTimers,
  type FeedState,
  type TaskLogStatus
} from "./taskLogShared";

/** 轮询循环的依赖：共享状态与三条回调 */
export interface PollLoopDeps {
  state: FeedState;
  /** 按偏移取一块日志（HTTP `GET …/log?offset=`） */
  fetchChunk: (offset: number) => Promise<TaskLogChunk>;
  /** 应用取到的日志（结束帧会把数据源置为 finished） */
  applyChunk: (chunk: TaskLogChunk) => void;
  onStatus: (status: TaskLogStatus, detail?: string) => void;
  pollInterval: number;
}

/**
 * HTTP offset 轮询：从当前偏移按间隔续读，读到结束帧或被停止即收手；
 * 取数失败进入 failed（之后由 retry 从当前偏移继续）。
 */
export function createPollLoop({
  state,
  fetchChunk,
  applyChunk,
  onStatus,
  pollInterval
}: PollLoopDeps) {
  const tick = async (): Promise<void> => {
    if (state.stopped || state.finished) return;
    try {
      const chunk = await fetchChunk(state.offset);
      if (state.stopped) return;
      applyChunk(chunk);
      if (state.finished) return;
      state.pollTimer = setTimeout(() => void tick(), pollInterval);
    } catch (error) {
      if (state.stopped) return;
      onStatus(
        "failed",
        String((error as { detail?: string })?.detail ?? error ?? "")
      );
    }
  };

  /** 开始（或失败重试后继续）轮询：已停止、已结束或已在轮询时忽略 */
  const startPolling = async (): Promise<void> => {
    if (state.stopped || state.finished || state.polling) return;
    state.polling = true;
    clearTimers(state);
    onStatus("polling");
    await tick();
  };

  return { startPolling };
}
