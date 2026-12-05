import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { message } from "@/utils/message";
import { fetchAllRows } from "@/utils/fetchAllRows";
import { createPageRequest } from "../plusPageRequest";
import type { RePlusPageProps } from "../types";

vi.mock("@/utils/message", () => ({ message: vi.fn() }));
vi.mock("@/utils/fetchAllRows", () => ({ fetchAllRows: vi.fn() }));

type ListMock = ReturnType<typeof vi.fn>;
type SetupOptions = {
  getColumnData?: ReturnType<typeof vi.fn>;
  fallbacks?: object;
  props?: Record<string, unknown>;
  routeParams?: Record<string, unknown>;
};

function setup(list: ListMock | undefined, options: SetupOptions = {}) {
  const dataList = ref<unknown[]>([]);
  const loadingStatus = ref(false);
  const loadError = ref("");
  const searchFields = ref<Record<string, unknown>>({ page: 1, size: 10 });
  const tablePagination = ref({ currentPage: 1, pageSize: 10, total: 0 });
  const emit = vi.fn();
  const getColumnData = options.getColumnData ?? vi.fn();
  const columnsInitCallback = vi.fn();
  const fieldsInitCallback = vi.fn();
  const api = { list };
  const props = {
    api,
    auth: { list: true },
    ...options.props
  } as RePlusPageProps;
  const handleGetData = createPageRequest({
    props,
    t: (key: string) => key,
    emit,
    routeParams: options.routeParams ?? {},
    dataList,
    loadingStatus,
    loadError,
    searchFields,
    tablePagination: tablePagination as never,
    getColumnData: getColumnData as never,
    columnsInitCallback,
    fieldsInitCallback,
    inlineMetaFallbacks: options.fallbacks as never
  });
  return {
    handleGetData,
    api,
    props,
    emit,
    getColumnData,
    columnsInitCallback,
    fieldsInitCallback,
    dataList,
    loadingStatus,
    loadError,
    searchFields,
    tablePagination
  };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/** 可控的列表响应：按需 resolve / reject，用于请求序号场景（载荷形态由各用例给出） */
function deferred() {
  let resolve: (value: unknown) => void = () => undefined;
  let reject: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<unknown>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const okResponse = (rows: object[] = [], extra: object = {}) => ({
  code: 1000,
  data: { results: rows, total: rows.length, ...extra }
});

describe("createPageRequest 错误态", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("成功时清空错误并落数据", async () => {
    const list = vi.fn().mockResolvedValue({
      code: 1000,
      data: { results: [{ pk: 1 }], total: 1 }
    });
    const { handleGetData, loadError, dataList } = setup(list);
    handleGetData();
    await flush();
    expect(loadError.value).toBe("");
    expect(dataList.value).toHaveLength(1);
  });

  it("业务失败记录 detail 供内联错误态使用", async () => {
    const list = vi
      .fn()
      .mockResolvedValue({ code: 1001, detail: "permission denied" });
    const { handleGetData, loadError, loadingStatus } = setup(list);
    handleGetData();
    await flush();
    expect(loadError.value).toBe("permission denied");
    expect(loadingStatus.value).toBe(false);
  });

  it("网络异常经 normalizeError 归一为可读错误", async () => {
    const list = vi.fn().mockRejectedValue({ detail: "gateway timeout" });
    const { handleGetData, loadError } = setup(list);
    handleGetData();
    await flush();
    expect(loadError.value).toBe("gateway timeout");
  });
});

describe("createPageRequest 请求装配", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("缺列表接口：直接收尾 loading，不发请求、不发 searchComplete", async () => {
    const ctx = setup(undefined);

    ctx.handleGetData();
    await flush();

    expect(ctx.loadingStatus.value).toBe(false);
    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it("请求期间进入 loading，成功后落总数并结束 loading", async () => {
    const pending = deferred();
    const list = vi.fn().mockReturnValue(pending.promise);
    const ctx = setup(list);

    ctx.handleGetData();
    expect(ctx.loadingStatus.value).toBe(true);

    pending.resolve(okResponse([{ pk: 1 }], { total: 41 }));
    await flush();

    expect(ctx.loadingStatus.value).toBe(false);
    expect(ctx.tablePagination.value.total).toBe(41);
  });

  it("查询参数：日期区间在副本上拆分、pk 集合扁平化，并与调用方参数合并", async () => {
    const list = vi.fn().mockResolvedValue(okResponse());
    const ctx = setup(list);
    ctx.searchFields.value = {
      page: 1,
      size: 10,
      created_time: ["2026-01-01", "2026-01-31"]
    };

    ctx.handleGetData({ dept: [{ pk: 1 }, { pk: 2 }] });
    await flush();

    expect(list).toHaveBeenCalledWith({
      page: 1,
      size: 10,
      created_time: ["2026-01-01", "2026-01-31"],
      created_time_after: "2026-01-01",
      created_time_before: "2026-01-31",
      updated_time_after: "",
      updated_time_before: "",
      dept: [1, 2]
    });
    // 派生的区间参数不写回搜索字段
    expect(ctx.searchFields.value).toEqual({
      page: 1,
      size: 10,
      created_time: ["2026-01-01", "2026-01-31"]
    });
  });

  it("beforeSearchSubmit：以页面改写后的参数发请求，返回空值时沿用原参数", async () => {
    const beforeSearchSubmit = vi.fn((params: object): object | undefined => ({
      ...params,
      extra: 1
    }));
    const list = vi.fn().mockResolvedValue(okResponse());
    const ctx = setup(list, { props: { beforeSearchSubmit } });

    ctx.handleGetData();
    await flush();
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ extra: 1 }));

    beforeSearchSubmit.mockImplementation(() => undefined);
    ctx.handleGetData({ page: 3 });
    await flush();
    expect(list).toHaveBeenLastCalledWith({
      page: 3,
      size: 10,
      created_time_after: "",
      created_time_before: "",
      updated_time_after: "",
      updated_time_before: ""
    });
  });

  it("接口对象与页面出口在创建时读取一次：之后对 props 的改写不影响已装配的页面", async () => {
    const original = vi.fn().mockResolvedValue(okResponse([{ pk: 1 }]));
    const replacement = vi.fn().mockResolvedValue(okResponse([{ pk: 2 }]));
    const ctx = setup(original);

    Reflect.set(ctx.props, "api", { list: replacement });
    Reflect.set(ctx.props, "isTree", true);
    ctx.handleGetData();
    await flush();

    expect(original).toHaveBeenCalledTimes(1);
    expect(replacement).not.toHaveBeenCalled();
    expect(fetchAllRows).not.toHaveBeenCalled();
  });

  it("列表方法在每次请求时读取：对同一接口对象的就地改写即时生效", async () => {
    const original = vi.fn().mockResolvedValue(okResponse([{ pk: 1 }]));
    const replacement = vi.fn().mockResolvedValue(okResponse([{ pk: 2 }]));
    const ctx = setup(original);

    Reflect.set(ctx.api, "list", replacement);
    ctx.handleGetData();
    await flush();

    expect(original).not.toHaveBeenCalled();
    expect(replacement).toHaveBeenCalledTimes(1);
    expect(ctx.dataList.value).toEqual([{ pk: 2 }]);
  });
});

describe("createPageRequest 请求序号", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("过期响应丢弃：后发先至的响应生效，先发的旧响应不覆盖数据、不发事件", async () => {
    const first = deferred();
    const second = deferred();
    const list = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const ctx = setup(list);

    ctx.handleGetData();
    ctx.handleGetData();
    second.resolve(okResponse([{ pk: 2 }]));
    await flush();
    expect(ctx.dataList.value).toEqual([{ pk: 2 }]);
    expect(ctx.loadingStatus.value).toBe(false);

    first.resolve(okResponse([{ pk: 1 }]));
    await flush();

    expect(ctx.dataList.value).toEqual([{ pk: 2 }]);
    expect(ctx.emit).toHaveBeenCalledTimes(1);
    expect(ctx.emit.mock.calls[0][1].res.data.results).toEqual([{ pk: 2 }]);
  });

  it("过期失败同样忽略：旧请求晚到的失败不写入错误态", async () => {
    const first = deferred();
    const second = deferred();
    const list = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const ctx = setup(list);

    ctx.handleGetData();
    ctx.handleGetData();
    second.resolve(okResponse([{ pk: 2 }]));
    await flush();
    first.reject({ detail: "late failure" });
    await flush();

    expect(ctx.loadError.value).toBe("");
    expect(ctx.loadingStatus.value).toBe(false);
  });

  it("失败请求同样占用序号：更早的请求晚到成功也被丢弃", async () => {
    const first = deferred();
    const second = deferred();
    const list = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const ctx = setup(list);

    ctx.handleGetData();
    ctx.handleGetData();
    second.resolve({ code: 1001, detail: "denied" });
    await flush();
    first.resolve(okResponse([{ pk: 1 }]));
    await flush();

    expect(ctx.dataList.value).toEqual([]);
    expect(ctx.loadError.value).toBe("denied");
    expect(ctx.emit).toHaveBeenCalledTimes(1);
  });
});

describe("createPageRequest 失败态", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("业务失败：错误提示带失败文案与 detail，缺 detail 时回落通用失败文案", async () => {
    const list = vi
      .fn()
      .mockResolvedValue({ code: 1001, detail: "quota exceeded" });
    const ctx = setup(list);

    ctx.handleGetData();
    await flush();

    expect(ctx.loadError.value).toBe("quota exceeded");
    expect(message).toHaveBeenCalledWith("results.failed，quota exceeded", {
      type: "error"
    });
    expect(ctx.emit).toHaveBeenCalledTimes(1);
    expect(ctx.loadingStatus.value).toBe(false);

    list.mockResolvedValue({ code: 1001 });
    ctx.handleGetData();
    await flush();

    expect(ctx.loadError.value).toBe("results.failed");
    expect(message).toHaveBeenLastCalledWith("results.failed，undefined", {
      type: "error"
    });
  });

  it("成功码但无数据：按失败处理", async () => {
    const list = vi.fn().mockResolvedValue({ code: 1000, data: null });
    const ctx = setup(list);

    ctx.handleGetData();
    await flush();

    expect(ctx.loadError.value).toBe("results.failed");
    expect(ctx.dataList.value).toEqual([]);
    expect(ctx.emit).toHaveBeenCalledTimes(1);
  });

  it("网络异常无可读 detail 时回落通用失败文案并结束 loading", async () => {
    const list = vi.fn().mockRejectedValue({ detail: "" });
    const ctx = setup(list);

    ctx.handleGetData();
    await flush();

    expect(ctx.loadError.value).toBe("results.failed");
    expect(ctx.loadingStatus.value).toBe(false);
    // 异常分支保留 http 层 toast，这里不再提示
    expect(message).not.toHaveBeenCalled();
  });

  it("searchComplete 载荷携带路由参数与搜索字段 / 列表数据的引用", async () => {
    const response = okResponse([{ pk: 1 }]);
    const list = vi.fn().mockResolvedValue(response);
    const routeParams = { status: "1" };
    const ctx = setup(list, { routeParams });

    ctx.handleGetData();
    await flush();

    const [event, payload] = ctx.emit.mock.calls[0];
    expect(event).toBe("searchComplete");
    expect(payload.routeParams).toBe(routeParams);
    expect(payload.searchFields).toBe(ctx.searchFields);
    expect(payload.dataList).toBe(ctx.dataList);
    expect(payload.res).toBe(response);
    expect(Object.keys(payload)).toEqual([
      "routeParams",
      "searchFields",
      "dataList",
      "res"
    ]);
  });
});
