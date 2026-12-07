import { describe, expect, it, vi } from "vitest";
import { ref, type Ref } from "vue";
import { useHistoryPagination, type HistoryPage } from "./useHistoryPagination";

/**
 * 历史分页共享层的加载态与过期响应口径：首屏加载态 / 失败态、过期首屏与上翻响应的
 * 丢弃、上翻的域上下文与滚动位置补偿、网络异常的传播边界、接口面。
 */

type Message = { id: number };
type Page = HistoryPage<Message>;
type Query = { beforeId?: number; limit: number; initial: boolean };
type FetchPage = (query: Query, scope: string) => Promise<Page | null>;

/** 可手动敲定的 Promise（模拟慢响应） */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const page = (ids: number[], hasMore: boolean): Page => ({
  results: ids.map(id => ({ id })),
  hasMore
});

/** 可测的滚动容器：内容高度与 scrollTop 读写落到闭包变量（jsdom 的布局量恒为 0） */
function createScroller() {
  let height = 0;
  let top = 0;
  const element = document.createElement("div");
  Object.defineProperties(element, {
    scrollHeight: { configurable: true, get: () => height },
    scrollTop: {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      }
    }
  });
  return {
    element,
    setHeight: (value: number) => {
      height = value;
    },
    setTop: (value: number) => {
      top = value;
    },
    top: () => top
  };
}

function setup(
  fetchPage: FetchPage,
  {
    scope,
    scroller
  }: { scope?: () => string; scroller?: Ref<HTMLElement | null> } = {}
) {
  const messages = ref<Message[]>([]);
  const pendingCount = ref(3);
  const scrollToBottom = vi.fn();
  const scopeForLoadMore = vi.fn(scope ?? (() => "room-1"));
  const pagination = useHistoryPagination<Message, string>({
    messages,
    scroller: scroller ?? ref(null),
    pendingCount,
    scrollToBottom,
    fetchPage,
    scopeForLoadMore
  });
  return {
    ...pagination,
    messages,
    pendingCount,
    scrollToBottom,
    scopeForLoadMore
  };
}

type Fixture = ReturnType<typeof setup>;

/** 首屏加载 [5, 6] 且还有更多 */
async function loaded(
  fetchPage: FetchPage,
  options: Parameters<typeof setup>[1] = {}
): Promise<Fixture> {
  const fixture = setup(fetchPage, options);
  await fixture.loadHistory("room-1");
  return fixture;
}

const ids = (fixture: Fixture) => fixture.messages.value.map(item => item.id);

describe("历史分页：首屏加载态与失败态", () => {
  it("拉取期间标记加载中，结束后清除；初始无失败态", async () => {
    const pending = deferred<Page>();
    const fetchPage = vi.fn<FetchPage>().mockReturnValue(pending.promise);
    const fixture = setup(fetchPage);
    expect(fixture.loadFailed.value).toBe(false);

    const run = fixture.loadHistory("room-1");
    expect(fixture.loadingHistory.value).toBe(true);
    pending.resolve(page([1], false));
    await run;
    expect(fixture.loadingHistory.value).toBe(false);
    expect(fixture.loadFailed.value).toBe(false);
  });

  it("业务失败（返回 null）：消息清空、标记失败态、仍然滚动到底", async () => {
    const fetchPage = vi.fn<FetchPage>().mockResolvedValue(null);
    const fixture = await loaded(fetchPage);

    expect(ids(fixture)).toEqual([]);
    expect(fixture.loadFailed.value).toBe(true);
    expect(fixture.loadingHistory.value).toBe(false);
    expect(fixture.scrollToBottom).toHaveBeenCalledTimes(1);
  });

  it("首屏加载期间到达的消息保留在页尾（不被整表替换吞掉）", async () => {
    const slow = deferred<Page>();
    const fetchPage = vi.fn<FetchPage>().mockReturnValue(slow.promise);
    const fixture = setup(fetchPage);

    const run = fixture.loadHistory("room-1");
    // 请求在途：乐观气泡 / WS 广播到达
    fixture.messages.value = [{ id: 101 }, { id: 102 }];
    slow.resolve(page([1, 2], true));
    await run;

    expect(ids(fixture)).toEqual([1, 2, 101, 102]);
    expect(fixture.hasMore.value).toBe(true);
    expect(fixture.loadFailed.value).toBe(false);
  });

  it("与首屏结果同 id 的到达消息不重复", async () => {
    const slow = deferred<Page>();
    const fetchPage = vi.fn<FetchPage>().mockReturnValue(slow.promise);
    const fixture = setup(fetchPage);

    const run = fixture.loadHistory("room-1");
    fixture.messages.value = [{ id: 2 }, { id: 103 }];
    slow.resolve(page([1, 2], false));
    await run;

    expect(ids(fixture)).toEqual([1, 2, 103]);
  });

  it("首屏业务失败时到达的消息保留，仅标记失败态", async () => {
    const slow = deferred<Page | null>();
    const fetchPage = vi.fn<FetchPage>().mockReturnValue(slow.promise);
    const fixture = setup(fetchPage);

    const run = fixture.loadHistory("room-1");
    fixture.messages.value = [{ id: 55 }];
    slow.resolve(null);
    await run;

    expect(ids(fixture)).toEqual([55]);
    expect(fixture.loadFailed.value).toBe(true);
  });

  it("失败不改写 hasMore：上次有更多时失败后仍为真，但消息已空、上翻不再请求", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockResolvedValueOnce(null);
    const fixture = await loaded(fetchPage);

    await fixture.loadHistory("room-1");
    expect(fixture.hasMore.value).toBe(true);
    expect(ids(fixture)).toEqual([]);

    await fixture.loadMore();
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("网络异常不逃逸出首屏加载：标记失败态并滚动到底", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockRejectedValue(new Error("network"));
    const fixture = setup(fetchPage);

    await expect(fixture.loadHistory("room-1")).resolves.toBeUndefined();

    expect(fixture.loadFailed.value).toBe(true);
    expect(fixture.loadingHistory.value).toBe(false);
    expect(fixture.scrollToBottom).toHaveBeenCalledTimes(1);
  });

  it("再次加载成功时清除失败态", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(page([2], false));
    const fixture = await loaded(fetchPage);

    await fixture.loadHistory("room-1");

    expect(fixture.loadFailed.value).toBe(false);
    expect(ids(fixture)).toEqual([2]);
  });
});

describe("历史分页：过期响应的丢弃", () => {
  it("过期的失败响应不标记失败态", async () => {
    const slow = deferred<Page | null>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(page([11], false));
    const fixture = setup(fetchPage);

    const stale = fixture.loadHistory("room-a");
    await fixture.loadHistory("room-b");
    slow.resolve(null);
    await stale;

    expect(fixture.loadFailed.value).toBe(false);
    expect(ids(fixture)).toEqual([11]);
  });

  it("过期响应挂起期间不占用加载态，也不重复滚动", async () => {
    const slow = deferred<Page>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(page([11], false));
    const fixture = setup(fetchPage);

    const stale = fixture.loadHistory("room-a");
    await fixture.loadHistory("room-b");
    expect(fixture.loadingHistory.value).toBe(false);

    slow.resolve(page([1, 2], true));
    await stale;

    expect(fixture.loadingHistory.value).toBe(false);
    expect(fixture.hasMore.value).toBe(false);
    expect(fixture.scrollToBottom).toHaveBeenCalledTimes(1);
  });

  it("上翻响应过期（期间切了会话）：不前插、不碰滚动位置，加载态复位", async () => {
    const slow = deferred<Page>();
    const scroller = createScroller();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(page([11], false));
    const fixture = await loaded(fetchPage, {
      scroller: ref(scroller.element)
    });
    scroller.setHeight(30);
    scroller.setTop(15);

    const more = fixture.loadMore();
    expect(fixture.loadingMore.value).toBe(true);
    await fixture.loadHistory("room-2");
    // 未决的旧上翻仍占用上翻加载态
    expect(fixture.loadingMore.value).toBe(true);
    scroller.setHeight(50);
    slow.resolve(page([1, 2], false));
    await more;

    expect(ids(fixture)).toEqual([11]);
    expect(scroller.top()).toBe(15);
    expect(fixture.loadingMore.value).toBe(false);
  });
});

describe("历史分页：上翻", () => {
  it("上翻期间标记加载中，重复触发不重复请求", async () => {
    const pending = deferred<Page>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockReturnValue(pending.promise);
    const fixture = await loaded(fetchPage);

    const more = fixture.loadMore();
    expect(fixture.loadingMore.value).toBe(true);
    await fixture.loadMore();
    expect(fetchPage).toHaveBeenCalledTimes(2);

    pending.resolve(page([1, 2], false));
    await more;

    expect(fixture.loadingMore.value).toBe(false);
    expect(ids(fixture)).toEqual([1, 2, 5, 6]);
  });

  it("上翻按调用时刻的会话取域上下文", async () => {
    let room = "room-1";
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockResolvedValueOnce(page([1], false));
    const fixture = await loaded(fetchPage, { scope: () => room });

    room = "room-2";
    await fixture.loadMore();

    expect(fetchPage).toHaveBeenLastCalledWith(
      { beforeId: 5, limit: 20, initial: false },
      "room-2"
    );
  });

  it("上翻业务失败（返回 null）：消息与 hasMore 不变，可再次上翻", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(page([1, 2], false));
    const fixture = await loaded(fetchPage);

    await fixture.loadMore();
    expect(ids(fixture)).toEqual([5, 6]);
    expect(fixture.hasMore.value).toBe(true);
    expect(fixture.loadingMore.value).toBe(false);

    await fixture.loadMore();
    expect(ids(fixture)).toEqual([1, 2, 5, 6]);
    expect(fetchPage).toHaveBeenLastCalledWith(
      { beforeId: 5, limit: 20, initial: false },
      "room-1"
    );
  });

  it("上翻网络异常向调用方传播，加载态复位、消息不变", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockRejectedValueOnce(new Error("network"));
    const fixture = await loaded(fetchPage);

    await expect(fixture.loadMore()).rejects.toThrow("network");

    expect(fixture.loadingMore.value).toBe(false);
    expect(ids(fixture)).toEqual([5, 6]);
  });

  it("首条 id 为 0 或负数时不上翻", async () => {
    const fetchPage = vi.fn<FetchPage>().mockResolvedValue(page([5], true));
    const fixture = await loaded(fetchPage);

    fixture.messages.value = [{ id: 0 }];
    await fixture.loadMore();
    fixture.messages.value = [{ id: -1 }];
    await fixture.loadMore();

    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("前插后保持视觉位置：新增内容的高度差补回 scrollTop", async () => {
    const slow = deferred<Page>();
    const scroller = createScroller();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockReturnValueOnce(slow.promise);
    const fixture = await loaded(fetchPage, {
      scroller: ref(scroller.element)
    });
    scroller.setHeight(30);
    scroller.setTop(15);

    const more = fixture.loadMore();
    // 前插的旧页让内容高度从 30 涨到 50
    scroller.setHeight(50);
    slow.resolve(page([1, 2], false));
    await more;

    expect(scroller.top()).toBe(35);
  });

  it("滚动容器未就绪时上翻不补偿、不报错", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockResolvedValueOnce(page([1], false));
    const fixture = await loaded(fetchPage);

    await expect(fixture.loadMore()).resolves.toBeUndefined();

    expect(ids(fixture)).toEqual([1, 5, 6]);
  });
});

describe("历史分页：接口面", () => {
  it("返回加载态与两个动作", () => {
    const fetchPage = vi.fn<FetchPage>().mockResolvedValue(page([], false));

    const pagination = useHistoryPagination<Message, string>({
      messages: ref([]),
      scroller: ref(null),
      pendingCount: ref(0),
      scrollToBottom: () => undefined,
      fetchPage,
      scopeForLoadMore: () => "room-1"
    });

    expect(Object.keys(pagination)).toEqual([
      "hasMore",
      "loadingHistory",
      "loadingMore",
      "loadFailed",
      "loadHistory",
      "loadMore"
    ]);
    expect(pagination.hasMore.value).toBe(false);
    expect(pagination.loadingMore.value).toBe(false);
  });

  it("上翻不改待读计数（待读计数只由首屏加载复位）", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockResolvedValueOnce(page([1], false));
    const fixture = await loaded(fetchPage);
    fixture.pendingCount.value = 2;

    await fixture.loadMore();

    expect(fixture.pendingCount.value).toBe(2);
  });

  it("首屏加载不等未决的上翻：先完成的历史整表替换后，旧上翻响应被丢弃", async () => {
    const slow = deferred<Page>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce(page([5, 6], true))
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(page([11, 12], true));
    const fixture = await loaded(fetchPage);

    const more = fixture.loadMore();
    await fixture.loadHistory("room-1");
    slow.resolve(page([1, 2], false));
    await more;

    expect(ids(fixture)).toEqual([11, 12]);
    expect(fixture.hasMore.value).toBe(true);
  });
});
