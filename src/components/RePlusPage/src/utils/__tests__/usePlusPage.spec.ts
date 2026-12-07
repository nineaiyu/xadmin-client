import { afterEach, describe, expect, it, vi } from "vitest";
import { computed, createApp, defineComponent, h, ref, type App } from "vue";
import { usePlusPage } from "../hook";
import type { RePlusPageProps } from "../types";

const mocks = vi.hoisted(() => ({
  route: { params: {}, query: {}, meta: { title: "systemUser" } },
  t: (key: string) => key,
  te: () => false,
  useState: vi.fn(),
  useColumns: vi.fn(),
  useData: vi.fn(),
  useSort: vi.fn(),
  useForm: vi.fn(),
  useButtons: vi.fn()
}));

vi.mock("vue-router", () => ({ useRoute: () => mocks.route }));
// 列装配会读 i18n（label 兜底）：只覆盖 useI18n，保留 createI18n 供 plugins/i18n 初始化
vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return { ...actual, useI18n: () => ({ t: mocks.t, te: mocks.te }) };
});
vi.mock("../usePlusPageState", () => ({ usePlusPageState: mocks.useState }));
vi.mock("../usePlusPageColumns", () => ({
  usePlusPageColumns: mocks.useColumns
}));
vi.mock("../usePlusPageData", () => ({ usePlusPageData: mocks.useData }));
vi.mock("../useTableSort", () => ({ useTableSort: mocks.useSort }));
vi.mock("../usePlusPageForm", () => ({ usePlusPageForm: mocks.useForm }));
vi.mock("../usePlusPageButtons", () => ({
  usePlusPageButtons: mocks.useButtons
}));

/** 各子 hook 的返回替身：引用稳定，便于断言「原样透出」 */
function buildStubs() {
  const state = {
    dataList: ref<unknown[]>([]),
    loadingStatus: ref(false),
    loadError: ref(""),
    treeProps: ref({
      hasChildren: "hasChildren",
      children: "children",
      checkStrictly: false
    }),
    selectedNum: ref(0),
    defaultValue: ref<Record<string, unknown>>({}),
    switchLoadMap: ref<Record<string, unknown>>({}),
    routeParams: { page: "2" },
    tablePagination: ref({ currentPage: 1, pageSize: 15, total: 0 }),
    searchFields: ref<Record<string, unknown>>({ size: 15, page: 1 }),
    pageTitle: computed(() => "systemUser"),
    tableBarData: ref({ size: "default", dynamicColumns: [], renderClass: [] }),
    handleTableBarChange: vi.fn(),
    handleFullscreen: vi.fn(),
    handleSelectionChange: vi.fn(),
    onSelectionCancel: vi.fn(),
    getSelectPks: vi.fn(() => [])
  };
  const columns = { formatColumnsRender: vi.fn() };
  const data = {
    handleReset: vi.fn(),
    handleSearch: vi.fn(),
    handleSizeChange: vi.fn(),
    handleCurrentChange: vi.fn(),
    handleGetData: vi.fn(),
    getPageColumn: vi.fn()
  };
  const sort = { handleSortChange: vi.fn() };
  const form = {
    handleAddOrEdit: vi.fn(),
    handleDetail: vi.fn(),
    handleDelete: vi.fn(),
    handleManyDelete: vi.fn(),
    batchDeleteLoading: ref(false)
  };
  const buttons = {
    operationButtons: computed(() => []),
    tableBarButtons: computed(() => []),
    viewedRowClassName: undefined
  };
  return { state, columns, data, sort, form, buttons };
}

type Stubs = ReturnType<typeof buildStubs>;

const apps: App[] = [];

afterEach(() => {
  apps.splice(0).forEach(app => app.unmount());
  vi.clearAllMocks();
});

/** 以最小宿主组件装配（onMounted 需要组件上下文） */
function mountPage(propsOverride: Record<string, unknown> = {}) {
  const stubs = buildStubs();
  mocks.useState.mockReturnValue(stubs.state as never);
  mocks.useColumns.mockReturnValue(stubs.columns as never);
  mocks.useData.mockReturnValue(stubs.data as never);
  mocks.useSort.mockReturnValue(stubs.sort as never);
  mocks.useForm.mockReturnValue(stubs.form as never);
  mocks.useButtons.mockReturnValue(stubs.buttons as never);

  const emit = vi.fn();
  const tableRef = ref();
  const props = { auth: { list: true }, ...propsOverride } as RePlusPageProps;
  const bag: { page?: ReturnType<typeof usePlusPage> } = {};
  const host = defineComponent({
    setup() {
      bag.page = usePlusPage(emit, tableRef, props);
      return () => h("div");
    }
  });
  const app = createApp(host);
  app.mount(document.createElement("div"));
  apps.push(app);
  return { page: bag.page!, emit, tableRef, props, stubs };
}

const stubCallOrder = () =>
  (
    [
      ["state", mocks.useState],
      ["columns", mocks.useColumns],
      ["data", mocks.useData],
      ["sort", mocks.useSort],
      ["form", mocks.useForm],
      ["buttons", mocks.useButtons]
    ] as Array<[string, ReturnType<typeof vi.fn>]>
  )
    .filter(([, mock]) => mock.mock.calls.length > 0)
    .map(([name]) => name);

/** 视图状态容器去掉 switchLoadMap / routeParams 后的其余键（即展开进各子 hook 的 viewState） */
function viewStateKeys(stubs: Stubs) {
  return Object.keys(stubs.state).filter(
    key => key !== "switchLoadMap" && key !== "routeParams"
  );
}

describe("usePlusPage 子 hook 接线", () => {
  it("按固定顺序装配六个子 hook，各调用一次", () => {
    mountPage();

    expect(stubCallOrder()).toEqual([
      "state",
      "columns",
      "data",
      "sort",
      "form",
      "buttons"
    ]);
    [
      mocks.useState,
      mocks.useColumns,
      mocks.useData,
      mocks.useSort,
      mocks.useForm,
      mocks.useButtons
    ].forEach(mock => expect(mock).toHaveBeenCalledTimes(1));
  });

  it("视图状态容器接收 props / emit / 表格实例 / 路由 / i18n 与基础列的列表列", () => {
    const { page, emit, tableRef, props } = mountPage({ localeName: "post" });

    const [stateArgs] = mocks.useState.mock.calls[0];
    expect(stateArgs.props).toBe(props);
    expect(stateArgs.emit).toBe(emit);
    expect(stateArgs.tableRef).toBe(tableRef);
    expect(stateArgs.route).toBe(mocks.route);
    expect(stateArgs.t).toBe(mocks.t);
    expect(stateArgs.te).toBe(mocks.te);
    expect(stateArgs.listColumns).toBe(page.listColumns);
  });

  it("列渲染 hook 接收基础列全集与 switchLoadMap；操作列按钮经延迟取值", () => {
    const { page, props, stubs } = mountPage();

    const [columnsArgs] = mocks.useColumns.mock.calls[0];
    expect(columnsArgs.props).toBe(props);
    expect(columnsArgs.t).toBe(mocks.t);
    expect(columnsArgs.te).toBe(mocks.te);
    expect(columnsArgs.listColumns).toBe(page.listColumns);
    expect(columnsArgs.searchColumns).toBe(page.searchColumns);
    expect(columnsArgs.switchLoadMap).toBe(stubs.state.switchLoadMap);
    expect(Object.keys(columnsArgs).sort()).toEqual(
      [
        "props",
        "t",
        "te",
        "listColumns",
        "detailColumns",
        "searchColumns",
        "getColumnData",
        "addOrEditRules",
        "addOrEditColumns",
        "searchDefaultValue",
        "addOrEditDefaultValue",
        "switchLoadMap",
        "getOperationButtons"
      ].sort()
    );

    // 按钮组 hook 晚于列渲染 hook 初始化：取值必须延迟到调用时
    expect(typeof columnsArgs.getOperationButtons).toBe("function");
    expect(columnsArgs.getOperationButtons()).toBe(
      stubs.buttons.operationButtons.value
    );
    expect(page.operationButtons).toBe(stubs.buttons.operationButtons);
  });

  it("请求 hook 接收视图状态、路由参数与基础列的取数入口，列装配回调即 formatColumnsRender", () => {
    const { emit, props, stubs } = mountPage();

    const [columnsArgs] = mocks.useColumns.mock.calls[0];
    const [dataArgs] = mocks.useData.mock.calls[0];
    expect(dataArgs.props).toBe(props);
    expect(dataArgs.emit).toBe(emit);
    expect(dataArgs.t).toBe(mocks.t);
    viewStateKeys(stubs).forEach(key => {
      expect(dataArgs[key]).toBe((stubs.state as Record<string, unknown>)[key]);
    });
    expect(dataArgs.routeParams).toBe(stubs.state.routeParams);
    expect(dataArgs.getColumnData).toBe(columnsArgs.getColumnData);
    expect(dataArgs.searchDefaultValue).toBe(columnsArgs.searchDefaultValue);
    expect(dataArgs.columnsInitCallback).toBe(
      stubs.columns.formatColumnsRender
    );
    expect("switchLoadMap" in dataArgs).toBe(false);
  });

  it("表头排序 hook 接收视图状态、表格实例与列表刷新入口", () => {
    const { tableRef, stubs } = mountPage();

    const [sortArgs] = mocks.useSort.mock.calls[0];
    viewStateKeys(stubs).forEach(key => {
      expect(sortArgs[key]).toBe((stubs.state as Record<string, unknown>)[key]);
    });
    expect(sortArgs.tableRef).toBe(tableRef);
    expect(sortArgs.handleGetData).toBe(stubs.data.handleGetData);
  });

  it("表单 hook 接收基础列全集、视图状态与列表刷新入口", () => {
    const { page, props, stubs } = mountPage();

    const [formArgs] = mocks.useForm.mock.calls[0];
    expect(formArgs.props).toBe(props);
    expect(formArgs.t).toBe(mocks.t);
    expect(formArgs.listColumns).toBe(page.listColumns);
    expect(formArgs.searchColumns).toBe(page.searchColumns);
    viewStateKeys(stubs).forEach(key => {
      expect(formArgs[key]).toBe((stubs.state as Record<string, unknown>)[key]);
    });
    expect(formArgs.handleGetData).toBe(stubs.data.handleGetData);
    expect(Object.keys(formArgs).sort()).toEqual(
      [
        "props",
        "t",
        "listColumns",
        "detailColumns",
        "searchColumns",
        "getColumnData",
        "addOrEditRules",
        "addOrEditColumns",
        "searchDefaultValue",
        "addOrEditDefaultValue",
        ...viewStateKeys(stubs),
        "handleGetData"
      ].sort()
    );
  });

  it("默认按钮组 hook 接收树配置 / 搜索字段 / 刷新入口与表单动作", () => {
    const { page, props, stubs } = mountPage();

    const [buttonsArgs] = mocks.useButtons.mock.calls[0];
    expect(Object.keys(buttonsArgs).sort()).toEqual(
      [
        "props",
        "t",
        "treeProps",
        "searchFields",
        "handleGetData",
        "getSelectPks",
        "handleAddOrEdit",
        "handleDelete",
        "handleDetail"
      ].sort()
    );
    expect(buttonsArgs.props).toBe(props);
    expect(buttonsArgs.t).toBe(mocks.t);
    expect(buttonsArgs.treeProps).toBe(stubs.state.treeProps);
    expect(buttonsArgs.searchFields).toBe(stubs.state.searchFields);
    expect(buttonsArgs.handleGetData).toBe(stubs.data.handleGetData);
    expect(buttonsArgs.getSelectPks).toBe(stubs.state.getSelectPks);
    expect(buttonsArgs.handleAddOrEdit).toBe(stubs.form.handleAddOrEdit);
    expect(buttonsArgs.handleDelete).toBe(stubs.form.handleDelete);
    expect(buttonsArgs.handleDetail).toBe(stubs.form.handleDetail);
    expect(page.viewedRowClassName).toBe(stubs.buttons.viewedRowClassName);
    expect(page.tableBarButtons).toBe(stubs.buttons.tableBarButtons);
  });

  it("返回值键集合与顺序固定，视图状态与各子 hook 产物原样透出", () => {
    const { page, emit, stubs } = mountPage();

    expect(Object.keys(page)).toEqual([
      "t",
      "dataList",
      "loadingStatus",
      "loadError",
      "treeProps",
      "selectedNum",
      "defaultValue",
      "tablePagination",
      "searchFields",
      "pageTitle",
      "tableBarData",
      "handleTableBarChange",
      "handleFullscreen",
      "handleSelectionChange",
      "onSelectionCancel",
      "getSelectPks",
      "listColumns",
      "searchColumns",
      "tableBarButtons",
      "operationButtons",
      "viewedRowClassName",
      "handleReset",
      "handleSearch",
      "getPageColumn",
      "handleGetData",
      "handleAddOrEdit",
      "handleDetail",
      "handleDelete",
      "handleManyDelete",
      "batchDeleteLoading",
      "handleSizeChange",
      "handleCurrentChange",
      "handleSortChange"
    ]);
    expect(emit).not.toHaveBeenCalled();
    expect(page.t).toBe(mocks.t);
    expect(page.dataList).toBe(stubs.state.dataList);
    expect(page.loadingStatus).toBe(stubs.state.loadingStatus);
    expect(page.loadError).toBe(stubs.state.loadError);
    expect(page.treeProps).toBe(stubs.state.treeProps);
    expect(page.selectedNum).toBe(stubs.state.selectedNum);
    expect(page.defaultValue).toBe(stubs.state.defaultValue);
    expect(page.tablePagination).toBe(stubs.state.tablePagination);
    expect(page.searchFields).toBe(stubs.state.searchFields);
    expect(page.pageTitle).toBe(stubs.state.pageTitle);
    expect(page.tableBarData).toBe(stubs.state.tableBarData);
    expect(page.handleTableBarChange).toBe(stubs.state.handleTableBarChange);
    expect(page.handleFullscreen).toBe(stubs.state.handleFullscreen);
    expect(page.handleSelectionChange).toBe(stubs.state.handleSelectionChange);
    expect(page.onSelectionCancel).toBe(stubs.state.onSelectionCancel);
    expect(page.getSelectPks).toBe(stubs.state.getSelectPks);
    expect(page.handleReset).toBe(stubs.data.handleReset);
    expect(page.handleSearch).toBe(stubs.data.handleSearch);
    expect(page.getPageColumn).toBe(stubs.data.getPageColumn);
    expect(page.handleGetData).toBe(stubs.data.handleGetData);
    expect(page.handleSizeChange).toBe(stubs.data.handleSizeChange);
    expect(page.handleCurrentChange).toBe(stubs.data.handleCurrentChange);
    expect(page.handleSortChange).toBe(stubs.sort.handleSortChange);
    expect(page.handleAddOrEdit).toBe(stubs.form.handleAddOrEdit);
    expect(page.handleDetail).toBe(stubs.form.handleDetail);
    expect(page.handleDelete).toBe(stubs.form.handleDelete);
    expect(page.handleManyDelete).toBe(stubs.form.handleManyDelete);
    expect(page.batchDeleteLoading).toBe(stubs.form.batchDeleteLoading);
  });

  it("挂载后以 getPageColumn(!!immediate) 触发首开：immediate=true 传 true", () => {
    const { stubs } = mountPage({ immediate: true });

    expect(stubs.data.getPageColumn).toHaveBeenCalledTimes(1);
    expect(stubs.data.getPageColumn).toHaveBeenCalledWith(true);
    expect(stubs.data.handleGetData).not.toHaveBeenCalled();
  });

  it("挂载后以 getPageColumn(!!immediate) 触发首开：immediate=false 传 false", () => {
    const { stubs } = mountPage({ immediate: false });

    expect(stubs.data.getPageColumn).toHaveBeenCalledWith(false);
  });

  it("挂载后以 getPageColumn(!!immediate) 触发首开：未声明 immediate 视同 false", () => {
    const { stubs } = mountPage();

    expect(stubs.data.getPageColumn).toHaveBeenCalledWith(false);
  });
});
