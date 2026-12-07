import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskLogChunk } from "@/api/task/task";
import { createPollLoop } from "../taskLogPolling";
import {
  closeSocket,
  createFeedState,
  dropSocket,
  type FeedState,
  type TaskLogStatus
} from "../taskLogShared";
import { deniedStatusOf } from "../taskLogSocket";

/**
 * 轮询循环与收尾动作的单元守护（经数据源整体的通道协作见 taskLogFeedChannels.spec.ts）。
 */

const chunk = (
  offset: number,
  content: string,
  finished = false
): TaskLogChunk => ({ offset, content, finished });

/** 起一个轮询循环：applyChunk 按数据源的真实语义推进偏移与结束态 */
function setupLoop(
  fetchChunk: (offset: number) => Promise<TaskLogChunk>,
  pollInterval = 1000
) {
  const state = createFeedState();
  const statuses: Array<[TaskLogStatus, string | undefined]> = [];
  const applied: TaskLogChunk[] = [];
  const loop = createPollLoop({
    state,
    fetchChunk,
    applyChunk: received => {
      state.offset = received.offset;
      state.finished = received.finished;
      applied.push(received);
    },
    onStatus: (status, detail) => statuses.push([status, detail]),
    pollInterval
  });
  return { state, statuses, applied, loop };
}

const statusNames = (statuses: Array<[TaskLogStatus, string | undefined]>) =>
  statuses.map(([name]) => name);

describe("createPollLoop", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("开始后先报 polling 再取数；读到结束帧即收手，不排下一轮", async () => {
    const fetchChunk = vi.fn(async () => chunk(3, "x", true));
    const pane = setupLoop(fetchChunk);

    await pane.loop.startPolling();

    expect(statusNames(pane.statuses)).toEqual(["polling"]);
    expect(fetchChunk).toHaveBeenCalledWith(0);
    expect(pane.applied).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("未结束时按间隔排下一轮，取数偏移跟着已读内容推进", async () => {
    const fetchChunk = vi
      .fn()
      .mockResolvedValueOnce(chunk(4, "a"))
      .mockResolvedValueOnce(chunk(8, "b"));
    const pane = setupLoop(fetchChunk);
    await pane.loop.startPolling();

    await vi.advanceTimersByTimeAsync(999);
    expect(fetchChunk).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchChunk).toHaveBeenLastCalledWith(4);

    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchChunk).toHaveBeenLastCalledWith(8);
  });

  it("轮询进行中再次开始被忽略：不叠加取数", async () => {
    let resolveFetch!: (value: TaskLogChunk) => void;
    const fetchChunk = vi.fn(
      () => new Promise<TaskLogChunk>(resolve => (resolveFetch = resolve))
    );
    const pane = setupLoop(fetchChunk);

    const first = pane.loop.startPolling();
    await pane.loop.startPolling();
    expect(fetchChunk).toHaveBeenCalledTimes(1);

    resolveFetch(chunk(1, "", true));
    await first;
    expect(statusNames(pane.statuses)).toEqual(["polling"]);
  });

  it("已停止或已结束时开始被忽略", async () => {
    const fetchChunk = vi.fn(async () => chunk(1, "x", true));

    const stopped = setupLoop(fetchChunk);
    stopped.state.stopped = true;
    await stopped.loop.startPolling();
    expect(fetchChunk).not.toHaveBeenCalled();

    const finished = setupLoop(fetchChunk);
    finished.state.finished = true;
    await finished.loop.startPolling();
    expect(fetchChunk).not.toHaveBeenCalled();
    expect(statusNames(finished.statuses)).toEqual([]);
  });

  it("取数进行中被停止：结果不落地、不排下一轮", async () => {
    let resolveFetch!: (value: TaskLogChunk) => void;
    const fetchChunk = vi.fn(
      () => new Promise<TaskLogChunk>(resolve => (resolveFetch = resolve))
    );
    const pane = setupLoop(fetchChunk);
    const pending = pane.loop.startPolling();

    pane.state.stopped = true;
    resolveFetch(chunk(4, "late"));
    await pending;
    await vi.advanceTimersByTimeAsync(5000);

    expect(pane.applied).toEqual([]);
    expect(fetchChunk).toHaveBeenCalledTimes(1);
    expect(statusNames(pane.statuses)).toEqual(["polling"]);
  });

  it("取数失败：报 failed 并带后端给的原因，不排下一轮", async () => {
    const fetchChunk = vi.fn(async () => {
      throw { detail: "日志文件不存在" };
    });
    const pane = setupLoop(fetchChunk);

    await pane.loop.startPolling();
    await vi.advanceTimersByTimeAsync(5000);

    expect(pane.statuses).toEqual([
      ["polling", undefined],
      ["failed", "日志文件不存在"]
    ]);
    expect(fetchChunk).toHaveBeenCalledTimes(1);
  });

  it("停止后才到达的取数失败不报", async () => {
    let rejectFetch!: (reason: unknown) => void;
    const fetchChunk = vi.fn(
      () =>
        new Promise<TaskLogChunk>((_resolve, reject) => (rejectFetch = reject))
    );
    const pane = setupLoop(fetchChunk);
    const pending = pane.loop.startPolling();

    pane.state.stopped = true;
    rejectFetch({ detail: "读取失败" });
    await pending;

    expect(statusNames(pane.statuses)).toEqual(["polling"]);
  });

  it("开始时清掉遗留的计时器", async () => {
    const pane = setupLoop(vi.fn(async () => chunk(1, "", true)));
    pane.state.idleTimer = setTimeout(() => undefined, 99999);
    pane.state.pollTimer = setTimeout(() => undefined, 99999);

    await pane.loop.startPolling();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("数据源收尾动作", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 带两条遗留计时器与一个连接的状态 */
  const armed = (): FeedState => {
    const state = createFeedState();
    state.pollTimer = setTimeout(() => undefined, 99999);
    state.idleTimer = setTimeout(() => undefined, 99999);
    state.socket = { close: vi.fn() };
    return state;
  };

  it("closeSocket：清计时器、关闭连接并丢弃句柄", () => {
    const state = armed();
    const close = state.socket?.close;

    closeSocket(state);

    expect(close).toHaveBeenCalledTimes(1);
    expect(state.socket).toBeNull();
    expect(state.pollTimer).toBeNull();
    expect(state.idleTimer).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dropSocket：连接已断开，只清计时器、不再调用 close", () => {
    const state = armed();
    const close = state.socket?.close;

    dropSocket(state);

    expect(close).not.toHaveBeenCalled();
    expect(state.socket).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("deniedStatusOf：4401 / 4403 是鉴权终态，其余断开交给降级", () => {
    expect(deniedStatusOf(4401)).toBe("unauthorized");
    expect(deniedStatusOf(4403)).toBe("forbidden");
    expect(deniedStatusOf(1006)).toBeNull();
    expect(deniedStatusOf(1000)).toBeNull();
    expect(deniedStatusOf(undefined)).toBeNull();
  });
});
