import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTaskLogFeed,
  type TaskLogChunk,
  type TaskLogStatus
} from "../taskLogFeed";

/**
 * createTaskLogFeed 通道协作守护：WS 与 HTTP 轮询两条通道的交接、
 * 终态后的静默、计时器的收尾与失败重试。
 * （基本收尾 / 降级路径见 taskLogFeed.spec.ts，默认 WS 通道见 taskLogSocket.spec.ts）
 */

type Handlers = {
  onMessage: (payload: unknown) => void;
  onClose: (code?: number) => void;
};

type StatusLog = Array<[status: TaskLogStatus, detail: string | undefined]>;

interface SetupOptions {
  fetchChunk?: (offset: number) => Promise<TaskLogChunk>;
  pushTimeout?: number;
  pollInterval?: number;
}

/** 一次数据源的替身环境：可控的推送通道、取数接口与状态记录 */
function setup(options: SetupOptions = {}) {
  const handlers = {} as Handlers;
  const socket = { close: vi.fn() };
  const statuses: StatusLog = [];
  const chunks: TaskLogChunk[] = [];
  const fetchChunk =
    options.fetchChunk ??
    vi.fn(async () => ({ offset: 0, content: "", finished: true }));
  const feed = createTaskLogFeed({
    url: "ws://localhost/ws/tasks/log/1",
    createSocket: (_url, captured) => {
      Object.assign(handlers, captured);
      return socket;
    },
    fetchChunk,
    onChunk: chunk => chunks.push(chunk),
    onStatus: (status, detail) => statuses.push([status, detail]),
    pollInterval: options.pollInterval ?? 1000,
    pushTimeout: options.pushTimeout ?? 5000
  });
  return { feed, handlers, socket, statuses, chunks, fetchChunk };
}

/** 一帧任务日志（服务端出站消息形态） */
const frame = (chunk: TaskLogChunk) => ({ action: "task_log", data: chunk });

/** 状态名序列（忽略附带的说明） */
const statusNames = (statuses: StatusLog) => statuses.map(([name]) => name);

describe("createTaskLogFeed 通道协作", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("每来一帧都重新计时：持续有帧就不会降级轮询", async () => {
    const pane = setup({ pushTimeout: 3000 });
    pane.feed.start();

    await vi.advanceTimersByTimeAsync(2000);
    pane.handlers.onMessage(
      frame({ offset: 1, content: "a", finished: false })
    );
    await vi.advanceTimersByTimeAsync(2000);
    pane.handlers.onMessage(
      frame({ offset: 2, content: "b", finished: false })
    );
    // 距最后一帧 2s：未超时
    await vi.advanceTimersByTimeAsync(2000);
    expect(statusNames(pane.statuses)).toEqual([
      "connecting",
      "streaming",
      "streaming"
    ]);
    expect(pane.fetchChunk).not.toHaveBeenCalled();

    // 距最后一帧满 3s：假活降级
    await vi.advanceTimersByTimeAsync(1000);
    expect(statusNames(pane.statuses)).toContain("polling");
  });

  it("首帧即结束：直接落定终态；之后连接自带的 close 事件不再触发降级轮询", async () => {
    const pane = setup();
    pane.feed.start();
    pane.handlers.onMessage(
      frame({ offset: 1, content: "done", finished: true })
    );
    expect(statusNames(pane.statuses)).toEqual(["connecting", "finished"]);

    // 数据源主动关闭连接后会再派发一次 close
    pane.handlers.onClose(1000);
    await vi.advanceTimersByTimeAsync(10000);

    expect(statusNames(pane.statuses)).toEqual(["connecting", "finished"]);
    expect(pane.fetchChunk).not.toHaveBeenCalled();
  });

  it("停止后连接的 close 事件不再改变状态", () => {
    const pane = setup();
    pane.feed.start();

    pane.feed.stop();
    pane.handlers.onClose(4401);

    expect(statusNames(pane.statuses)).toEqual(["connecting"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("停止后或已结束时 retry 不生效", async () => {
    const stopped = setup();
    stopped.feed.start();
    stopped.feed.stop();
    stopped.feed.retry();
    await vi.advanceTimersByTimeAsync(5000);
    expect(stopped.fetchChunk).not.toHaveBeenCalled();

    const finished = setup();
    finished.feed.start();
    finished.handlers.onMessage(
      frame({ offset: 1, content: "", finished: true })
    );
    finished.feed.retry();
    await vi.advanceTimersByTimeAsync(5000);
    expect(finished.fetchChunk).not.toHaveBeenCalled();
  });

  it("取数进行中被停止：迟到的结果不落地", async () => {
    let resolveFetch!: (chunk: TaskLogChunk) => void;
    const fetchChunk = vi.fn(
      () => new Promise<TaskLogChunk>(resolve => (resolveFetch = resolve))
    );
    const pane = setup({ fetchChunk });
    pane.feed.start();
    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchChunk).toHaveBeenCalledTimes(1);

    pane.feed.stop();
    resolveFetch({ offset: 4, content: "late", finished: false });
    await vi.advanceTimersByTimeAsync(5000);

    expect(pane.chunks).toEqual([]);
    expect(statusNames(pane.statuses)).toEqual(["connecting", "polling"]);
  });

  it("轮询进行中再次收到降级信号不叠加轮询", async () => {
    const fetchChunk = vi.fn(async () => ({
      offset: 1,
      content: "x",
      finished: false
    }));
    const pane = setup({ fetchChunk });
    pane.feed.start();

    pane.handlers.onClose(1006);
    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchChunk).toHaveBeenCalledTimes(1);
    expect(statusNames(pane.statuses)).toEqual(["connecting", "polling"]);
  });

  it("取数失败且错误没有 detail：以错误原文作为说明", async () => {
    const pane = setup({
      fetchChunk: vi.fn(async () => {
        throw new Error("boom");
      })
    });
    pane.feed.start();

    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(0);

    expect(pane.statuses.at(-1)).toEqual(["failed", "Error: boom"]);
  });

  it("轮询中途失败后 retry：从上次读到的偏移续读", async () => {
    const fetchChunk = vi
      .fn()
      .mockResolvedValueOnce({ offset: 4, content: "a", finished: false })
      .mockRejectedValueOnce({ detail: "读取失败" })
      .mockResolvedValueOnce({ offset: 8, content: "b", finished: true });
    const pane = setup({ fetchChunk });
    pane.feed.start();
    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(1000);
    expect(statusNames(pane.statuses).at(-1)).toBe("failed");

    pane.feed.retry();
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchChunk).toHaveBeenLastCalledWith(4);
    expect(pane.chunks.map(chunk => chunk.content)).toEqual(["a", "b"]);
    expect(statusNames(pane.statuses).at(-1)).toBe("finished");
  });

  it("没有内容的帧只推进偏移，不派发", async () => {
    const fetchChunk = vi.fn(async () => ({
      offset: 9,
      content: "tail",
      finished: true
    }));
    const pane = setup({ fetchChunk });
    pane.feed.start();

    pane.handlers.onMessage(frame({ offset: 5, content: "", finished: false }));
    expect(pane.chunks).toEqual([]);
    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchChunk).toHaveBeenCalledWith(5);
  });

  it("轮询读到结束帧：收尾、不再排下一轮", async () => {
    const fetchChunk = vi
      .fn()
      .mockResolvedValueOnce({ offset: 1, content: "x", finished: false })
      .mockResolvedValueOnce({ offset: 2, content: "done", finished: true });
    const pane = setup({ fetchChunk });
    pane.feed.start();
    pane.handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(1000);

    expect(statusNames(pane.statuses).at(-1)).toBe("finished");
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);
    expect(fetchChunk).toHaveBeenCalledTimes(2);
  });
});
