import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAllRows } from "@/utils/fetchAllRows";
import { handleTree } from "@/utils/tree";
import { createPageRequest } from "../plusPageRequest";
import type { RePlusPageProps } from "../types";

vi.mock("@/utils/fetchAllRows", () => ({ fetchAllRows: vi.fn() }));
vi.mock("@/utils/tree", () => ({
  handleTree: vi.fn((rows: object[]) =>
    rows.map(row => ({ ...row, tree: true }))
  )
}));

type ListMock = ReturnType<typeof vi.fn>;
type SetupOptions = {
  getColumnData?: ReturnType<typeof vi.fn>;
  fallbacks?: object;
  props?: Record<string, unknown>;
  routeParams?: Record<string, unknown>;
};

function setup(list: ListMock, options: SetupOptions = {}) {
  const dataList = ref<unknown[]>([]);
  const loadingStatus = ref(false);
  const loadError = ref("");
  const searchFields = ref<Record<string, unknown>>({ page: 1, size: 10 });
  const tablePagination = ref({ currentPage: 1, pageSize: 10, total: 0 });
  const emit = vi.fn();
  const getColumnData = options.getColumnData ?? vi.fn();
  const columnsInitCallback = vi.fn();
  const fieldsInitCallback = vi.fn();
  const handleGetData = createPageRequest({
    props: {
      api: { list },
      auth: { list: true },
      ...options.props
    } as RePlusPageProps,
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

type Ctx = ReturnType<typeof setup>;

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const okResponse = (rows: object[] = [], extra: object = {}) => ({
  code: 1000,
  data: { results: rows, total: rows.length, ...extra }
});

const inlineCall = (ctx: Ctx) => {
  ctx.handleGetData({ with_meta: 1 }, { inline: true });
  return flush();
};

const apiFn = () => vi.fn();

describe("createPageRequest 数据落位", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("非树形列表直接请求：原始行不经建树", async () => {
    const rows = [{ pk: 1 }, { pk: 2 }];
    const list = vi.fn().mockResolvedValue(okResponse(rows));
    const ctx = setup(list);

    ctx.handleGetData();
    await flush();

    expect(ctx.dataList.value).toEqual(rows);
    expect(handleTree).not.toHaveBeenCalled();
    expect(fetchAllRows).not.toHaveBeenCalled();
  });

  it("树形列表经 fetchAllRows 全量拉取，行数据建树后落位", async () => {
    const rows = [{ pk: 1 }, { pk: 2 }];
    const list = vi.fn();
    vi.mocked(fetchAllRows).mockResolvedValue(okResponse(rows) as never);
    const ctx = setup(list, { props: { isTree: true } });

    ctx.handleGetData();
    await flush();

    expect(fetchAllRows).toHaveBeenCalledWith(list, expect.any(Object));
    expect(list).not.toHaveBeenCalled();
    expect(handleTree).toHaveBeenCalledWith(rows);
    expect(ctx.dataList.value).toEqual([
      { pk: 1, tree: true },
      { pk: 2, tree: true }
    ]);
  });

  it("声明 searchResultFormat 时以页面出口的返回值为准，不再建树", async () => {
    const rows = [{ pk: 1 }, { pk: 2 }];
    const searchResultFormat = vi.fn((data: object[]) => data.slice(0, 1));
    const list = vi.fn().mockResolvedValue(okResponse(rows));
    const ctx = setup(list, { props: { searchResultFormat } });

    ctx.handleGetData();
    await flush();

    expect(searchResultFormat).toHaveBeenCalledWith(rows);
    expect(ctx.dataList.value).toEqual([{ pk: 1 }]);
    expect(handleTree).not.toHaveBeenCalled();
  });
});

describe("createPageRequest 内联元数据", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("内联元数据只回一侧键时，缺失侧回退分离请求（另一侧仍用内联载荷）", async () => {
    const apiFields = apiFn();
    const apiColumns = apiFn();
    const getColumnData = vi.fn();
    const list = vi.fn().mockResolvedValue({
      code: 1000,
      data: {
        results: [],
        total: 0,
        // 只回列元数据，缺 search_fields
        search_columns: { fields: [] }
      }
    });
    const ctx = setup(list, {
      getColumnData,
      fallbacks: { columns: apiColumns, fields: apiFields }
    });

    await inlineCall(ctx);

    expect(getColumnData).toHaveBeenCalledTimes(1);
    const [columnsArg, fieldsArg, , , , , inlineMeta] =
      getColumnData.mock.calls[0];
    // 已内联的一侧不再发分离请求；缺失的一侧传入回退函数
    expect(columnsArg).toBeNull();
    expect(fieldsArg).toBe(apiFields);
    expect(inlineMeta).toMatchObject({
      search_columns: { fields: [] }
    });
    expect(inlineMeta.search_fields).toBeUndefined();
    expect(apiColumns).not.toHaveBeenCalled();
  });

  it("两侧键齐全：不回退分离请求，内联载荷原样交给列装配", async () => {
    const getColumnData = vi.fn();
    const list = vi.fn().mockResolvedValue(
      okResponse([], {
        search_columns: [{ key: "name" }],
        search_fields: [{ key: "name" }]
      })
    );
    const ctx = setup(list, {
      getColumnData,
      fallbacks: { columns: apiFn(), fields: apiFn() }
    });

    await inlineCall(ctx);

    expect(getColumnData).toHaveBeenCalledWith(
      null,
      null,
      ctx.columnsInitCallback,
      ctx.fieldsInitCallback,
      {},
      {},
      {
        search_columns: [{ key: "name" }],
        search_fields: [{ key: "name" }]
      }
    );
  });

  it("只回搜索字段：列一侧回退分离请求", async () => {
    const columns = apiFn();
    const getColumnData = vi.fn();
    const list = vi
      .fn()
      .mockResolvedValue(okResponse([], { search_fields: [{ key: "name" }] }));
    const ctx = setup(list, {
      getColumnData,
      fallbacks: { columns, fields: apiFn() }
    });

    await inlineCall(ctx);

    const [columnsArg, fieldsArg] = getColumnData.mock.calls[0];
    expect(columnsArg).toBe(columns);
    expect(fieldsArg).toBeNull();
  });

  it("未提供回退接口时缺侧按空值交给列装配", async () => {
    const getColumnData = vi.fn();
    const list = vi
      .fn()
      .mockResolvedValue(okResponse([], { search_columns: [{ key: "name" }] }));
    const ctx = setup(list, { getColumnData });

    await inlineCall(ctx);

    const [columnsArg, fieldsArg] = getColumnData.mock.calls[0];
    expect(columnsArg).toBeNull();
    expect(fieldsArg).toBeNull();
  });

  it("内联响应两侧都缺：交调用方回退分离请求，不触发列装配", async () => {
    const onInlineMetaMissing = vi.fn();
    const list = vi.fn().mockResolvedValue(okResponse([{ pk: 1 }]));
    const ctx = setup(list);

    ctx.handleGetData({ with_meta: 1 }, { inline: true, onInlineMetaMissing });
    await flush();

    expect(onInlineMetaMissing).toHaveBeenCalledTimes(1);
    expect(ctx.getColumnData).not.toHaveBeenCalled();
    expect(ctx.emit).toHaveBeenCalledTimes(1);
  });

  it("非内联请求即使响应带元数据键也不消费", async () => {
    const onInlineMetaMissing = vi.fn();
    const list = vi
      .fn()
      .mockResolvedValue(okResponse([], { search_columns: [{ key: "name" }] }));
    const ctx = setup(list, { routeParams: { status: "1" } });

    ctx.handleGetData({}, { onInlineMetaMissing });
    await flush();

    expect(ctx.getColumnData).not.toHaveBeenCalled();
    expect(onInlineMetaMissing).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledTimes(1);
    expect(ctx.emit).toHaveBeenCalledTimes(1);
  });

  it("带路由参数的内联首包：元数据装配后补一次查询，首包回调不发 searchComplete", async () => {
    const response = okResponse([{ pk: 1 }], {
      search_fields: [{ key: "name" }]
    });
    const list = vi.fn().mockResolvedValue(response);
    const ctx = setup(list, { routeParams: { status: "1" } });

    await inlineCall(ctx);

    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[0][0]).toEqual(
      expect.objectContaining({ with_meta: 1 })
    );
    // 补查不带首包的一次性参数
    expect(list.mock.calls[1][0]).not.toHaveProperty("with_meta");
    expect(ctx.emit).toHaveBeenCalledTimes(1);
    expect(ctx.emit.mock.calls[0][1].res).toBe(response);
  });

  it("无路由参数的内联首包不补查", async () => {
    const list = vi
      .fn()
      .mockResolvedValue(okResponse([], { search_fields: [{ key: "name" }] }));
    const ctx = setup(list);

    await inlineCall(ctx);

    expect(list).toHaveBeenCalledTimes(1);
    expect(ctx.emit).toHaveBeenCalledTimes(1);
  });
});
