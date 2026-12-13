import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSearchEvents } from "../plusPageSearchEvents";
import { createDeleteActions } from "../plusPageDelete";

const mocks = vi.hoisted(() => ({
  confirmImpact: vi.fn(),
  handleOperation: vi.fn()
}));

vi.mock("../impact", () => ({ confirmImpact: mocks.confirmImpact }));
vi.mock("../handle", () => ({ handleOperation: mocks.handleOperation }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

function setupSearch(page = 1) {
  const searchFields = ref<{ page?: number; size?: number }>({
    page,
    size: 15
  });
  const tablePagination = ref({ currentPage: page, pageSize: 15, total: 0 });
  const handleGetData = vi.fn();
  const events = createSearchEvents({
    searchFields,
    defaultValue: ref({}),
    tablePagination,
    handleGetData
  });
  return { events, searchFields, tablePagination, handleGetData };
}

type DeleteSetupOptions = {
  rows?: unknown[];
  page?: number;
  pks?: (string | number)[];
  failures?: Array<{ pk: string; detail: string }>;
};

function setupDelete(options: DeleteSetupOptions = {}) {
  const dataList = ref<unknown[]>(options.rows ?? [{}]);
  const searchFields = ref<{ page?: number }>({ page: options.page ?? 1 });
  const tablePagination = ref({
    currentPage: options.page ?? 1,
    pageSize: 15
  });
  const handleGetData = vi.fn();
  const onSelectionCancel = vi.fn();
  const api = {
    destroy: vi.fn(() => Promise.resolve({ code: 1000, detail: "ok" })),
    batchDestroy: vi.fn(() =>
      Promise.resolve({
        code: 1000,
        detail: "ok",
        data: { failures: options.failures ?? [] }
      })
    )
  };
  const actions = createDeleteActions({
    rawApi: {} as never,
    api: api as never,
    t: (key: string) => key,
    dataList,
    searchFields,
    tablePagination,
    selectedNum: ref(1),
    getSelectPks: (() => options.pks ?? ["1"]) as never,
    onSelectionCancel,
    handleGetData
  });
  return {
    actions,
    searchFields,
    tablePagination,
    handleGetData,
    onSelectionCancel,
    api
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.confirmImpact.mockResolvedValue(true);
  // 模拟 handleOperation 的成功链路：成功回调后收尾 requestEnd
  mocks.handleOperation.mockImplementation(
    (options: {
      apiReq: Promise<unknown>;
      success?: (res: unknown) => void;
      requestEnd?: (options?: unknown) => void;
    }) =>
      options.apiReq.then(res => {
        options.success?.(res);
        options.requestEnd?.(options);
      })
  );
});

describe("createSearchEvents", () => {
  it("切换每页条数后回到第一页并刷新", () => {
    const { events, searchFields, tablePagination, handleGetData } =
      setupSearch(3);

    events.handleSizeChange(50);

    expect(searchFields.value.page).toBe(1);
    expect(searchFields.value.size).toBe(50);
    expect(tablePagination.value.currentPage).toBe(1);
    expect(handleGetData).toHaveBeenCalledTimes(1);
  });

  it("翻页保留目标页码并刷新", () => {
    const { events, searchFields, tablePagination, handleGetData } =
      setupSearch(1);

    events.handleCurrentChange(4);

    expect(searchFields.value.page).toBe(4);
    expect(tablePagination.value.currentPage).toBe(1);
    expect(handleGetData).toHaveBeenCalledTimes(1);
  });
});

describe("createDeleteActions", () => {
  it("删除当前页最后一条时页码回落到上一页", async () => {
    const { actions, searchFields, tablePagination, handleGetData } =
      setupDelete({ rows: [{}], page: 2 });

    await actions.handleDelete({ pk: 1 });

    expect(tablePagination.value.currentPage).toBe(1);
    expect(searchFields.value.page).toBe(1);
    expect(handleGetData).toHaveBeenCalledTimes(1);
  });

  it("当前页仍有其它数据时不回退页码", async () => {
    const { actions, searchFields, tablePagination, handleGetData } =
      setupDelete({ rows: [{}, {}], page: 2 });

    await actions.handleDelete({ pk: 1 });

    expect(tablePagination.value.currentPage).toBe(2);
    expect(searchFields.value.page).toBe(2);
    expect(handleGetData).toHaveBeenCalledTimes(1);
  });

  it("第一页删空不回退（页码保持 1）", async () => {
    const { actions, tablePagination, searchFields } = setupDelete({
      rows: [{}],
      page: 1
    });

    await actions.handleDelete({ pk: 1 });

    expect(tablePagination.value.currentPage).toBe(1);
    expect(searchFields.value.page).toBe(1);
  });

  it("批量删除整页数据时页码回落到上一页", async () => {
    const { actions, searchFields, tablePagination, handleGetData } =
      setupDelete({ rows: [{}, {}], page: 3, pks: ["1", "2"] });

    await actions.handleManyDelete();

    expect(tablePagination.value.currentPage).toBe(2);
    expect(searchFields.value.page).toBe(2);
    expect(handleGetData).toHaveBeenCalledTimes(1);
  });

  it("批量删除部分失败时按实际删除量判断，不误回退", async () => {
    const { actions, tablePagination, searchFields } = setupDelete({
      rows: [{}, {}],
      page: 3,
      pks: ["1", "2"],
      failures: [{ pk: "2", detail: "引用中" }]
    });

    await actions.handleManyDelete();

    // 仅删除 1 条，当前页还剩 1 条：页码保持第 3 页
    expect(tablePagination.value.currentPage).toBe(3);
    expect(searchFields.value.page).toBe(3);
  });

  it("用户取消影响面确认时不发请求、不改页码", async () => {
    mocks.confirmImpact.mockResolvedValue(false);
    const { actions, tablePagination, handleGetData, api } = setupDelete({
      rows: [{}],
      page: 2
    });

    await actions.handleDelete({ pk: 1 });

    expect(api.destroy).not.toHaveBeenCalled();
    expect(tablePagination.value.currentPage).toBe(2);
    expect(handleGetData).not.toHaveBeenCalled();
  });
});
