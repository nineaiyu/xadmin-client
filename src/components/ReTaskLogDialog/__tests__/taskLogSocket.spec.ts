import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTaskLogFeed,
  type TaskLogChunk,
  type TaskLogStatus
} from "../taskLogFeed";

/** WS 实例替身：记录构造参数、消息回调登记与原生事件监听 */
const wsMocks = vi.hoisted(() => ({
  instances: [] as Array<{ url?: string; options?: Record<string, unknown> }>,
  onMessage: vi.fn(),
  addEventListener: vi.fn(),
  close: vi.fn()
}));

vi.mock("@/utils/websocket", () => ({
  WS: class {
    socket = { addEventListener: wsMocks.addEventListener };
    constructor(url?: string, options?: Record<string, unknown>) {
      wsMocks.instances.push({ url, options });
    }
    onMessage(callback: (data: unknown) => void) {
      wsMocks.onMessage(callback);
    }
    close() {
      wsMocks.close();
    }
  }
}));

/**
 * 默认 WS 通道守护：数据源不注入 createSocket 时的接线——
 * 不自动重连、消息回调交给 WS 实例、原生 close 事件的码经同一入口上报。
 */

type StatusLog = Array<[status: TaskLogStatus, detail: string | undefined]>;

const frame = (chunk: TaskLogChunk) => ({ action: "task_log", data: chunk });

const statusNames = (statuses: StatusLog) => statuses.map(([name]) => name);

describe("createTaskLogFeed 默认 WS 通道", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    wsMocks.instances.length = 0;
    for (const mock of [
      wsMocks.onMessage,
      wsMocks.addEventListener,
      wsMocks.close
    ]) {
      mock.mockReset();
    }
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** 以默认通道起一个数据源，返回状态记录与收到的日志 */
  const startDefault = () => {
    const statuses: StatusLog = [];
    const chunks: TaskLogChunk[] = [];
    const feed = createTaskLogFeed({
      url: "ws://localhost/ws/tasks/log/5",
      fetchChunk: vi.fn(async () => ({
        offset: 0,
        content: "",
        finished: true
      })),
      onChunk: chunk => chunks.push(chunk),
      onStatus: (status, detail) => statuses.push([status, detail]),
      pollInterval: 1000,
      pushTimeout: 5000
    });
    feed.start();
    return { feed, statuses, chunks };
  };

  it("以「不自动重连」建连，并把消息回调登记给 WS 实例", () => {
    startDefault();

    expect(wsMocks.instances).toEqual([
      {
        url: "ws://localhost/ws/tasks/log/5",
        options: { autoReconnect: false }
      }
    ]);
    expect(wsMocks.onMessage).toHaveBeenCalledTimes(1);
    expect(wsMocks.onMessage).toHaveBeenCalledWith(expect.any(Function));
  });

  it("只挂原生 close 监听取事件码：4403 直接给鉴权终态", () => {
    const pane = startDefault();
    expect(wsMocks.addEventListener).toHaveBeenCalledWith(
      "close",
      expect.any(Function)
    );

    (wsMocks.addEventListener.mock.calls[0][1] as (event: unknown) => void)({
      code: 4403
    });

    expect(statusNames(pane.statuses)).toEqual(["connecting", "forbidden"]);
  });

  it("登记给 WS 的消息回调接入数据源：日志落地并标记为流式", () => {
    const pane = startDefault();

    wsMocks.onMessage.mock.calls[0][0](
      frame({ offset: 3, content: "live", finished: false })
    );

    expect(pane.chunks.map(chunk => chunk.content)).toEqual(["live"]);
    expect(statusNames(pane.statuses)).toEqual(["connecting", "streaming"]);
    pane.feed.stop();
  });

  it("收尾与停止都经 WS 实例的 close 断开连接", () => {
    startDefault();
    wsMocks.onMessage.mock.calls[0][0](
      frame({ offset: 1, content: "", finished: true })
    );
    expect(wsMocks.close).toHaveBeenCalledTimes(1);

    const stopped = startDefault();
    stopped.feed.stop();
    expect(wsMocks.close).toHaveBeenCalledTimes(2);
  });
});
