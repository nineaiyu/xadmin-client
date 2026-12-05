import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref, type App } from "vue";
import { usePlusPage } from "../hook";
import { OPERATION_COLUMN_KEY, SELECTION_COLUMN_KEY } from "../constants";
import type { RePlusPageProps } from "../types";

const mocks = vi.hoisted(() => ({
  route: {
    params: {} as Record<string, unknown>,
    query: {} as Record<string, unknown>,
    meta: { title: "systemUser" }
  },
  t: (key: string) => key,
  te: vi.fn(() => false),
  openDialogDrawer: vi.fn(),
  message: vi.fn()
}));

// 真实子 hook 的依赖链会求值到 router（createRouter）：只覆盖 useRoute
vi.mock("vue-router", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-router")>();
  return { ...actual, useRoute: () => mocks.route };
});
// 列装配会读 i18n（label 兜底）：只覆盖 useI18n，保留 createI18n 供 plugins/i18n 初始化
vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return { ...actual, useI18n: () => ({ t: mocks.t, te: mocks.te }) };
});
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("../handle", async importOriginal => {
  const actual = await importOriginal<typeof import("../handle")>();
  return { ...actual, openDialogDrawer: mocks.openDialogDrawer };
});

type Page = ReturnType<typeof usePlusPage>;

const NAME_COLUMN = {
  key: "name",
  label: "名称",
  input_type: "input",
  table_show: 1
};

/** 首开 with_meta=1 响应：列表数据 + 内联列 / 搜索字段元数据 */
const inlineResponse = () => ({
  code: 1000,
  data: {
    results: [{ pk: 1, name: "Ada" }],
    total: 1,
    search_columns: [NAME_COLUMN],
    search_fields: [{ key: "name", label: "名称", input_type: "input" }]
  }
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const apps: App[] = [];

beforeEach(() => {
  mocks.route.params = {};
  mocks.route.query = {};
});

afterEach(() => {
  apps.splice(0).forEach(app => app.unmount());
});

/** 以最小宿主组件装配真实子 hook（onMounted / watch 需要组件上下文） */
function mountPage(
  options: {
    props?: Record<string, unknown>;
    list?: ReturnType<typeof vi.fn>;
  } = {}
) {
  const list = options.list ?? vi.fn().mockResolvedValue(inlineResponse());
  const props = {
    api: { list },
    auth: {
      list: true,
      create: true,
      partialUpdate: true,
      destroy: true,
      retrieve: true
    },
    immediate: true,
    selection: true,
    operation: true,
    ...options.props
  } as RePlusPageProps;
  const emit = vi.fn();
  const tableRef = ref();
  const bag: { page?: Page } = {};
  const host = defineComponent({
    setup() {
      bag.page = usePlusPage(emit, tableRef, props);
      return () => h("div");
    }
  });
  const app = createApp(host);
  app.mount(document.createElement("div"));
  apps.push(app);
  return { page: bag.page!, emit, tableRef, list, app };
}

const columnKeys = (page: Page) =>
  page.listColumns.value.map(column => column._column?.key);

const buttonCodes = (page: Page, key: "operationButtons" | "tableBarButtons") =>
  page[key].value.map(button => button.code);

describe("usePlusPage 首开与列装配（真实子 hook）", () => {
  it("immediate=true：挂载即以 with_meta=1 发首包，内联元数据驱动列装配", async () => {
    const { page, list, emit } = mountPage();

    // onMounted 同步触发首包
    expect(list).toHaveBeenCalledTimes(1);
    expect(list.mock.calls[0][0]).toEqual(
      expect.objectContaining({ with_meta: 1, page: 1, size: 15 })
    );
    expect(page.loadingStatus.value).toBe(true);

    await flush();
    expect(page.dataList.value).toEqual([{ pk: 1, name: "Ada" }]);
    expect(page.loadingStatus.value).toBe(false);
    expect(page.loadError.value).toBe("");
    expect(page.tablePagination.value.total).toBe(1);
    // 列装配回调即列渲染 hook 的 formatColumnsRender：多选列在前、操作列在后
    expect(columnKeys(page)).toEqual([
      SELECTION_COLUMN_KEY,
      "name",
      OPERATION_COLUMN_KEY
    ]);
    expect(page.searchColumns.value.map(column => column.prop)).toEqual([
      "name"
    ]);
    // 派生的区间参数不写回搜索字段
    expect(Object.keys(page.searchFields.value)).not.toContain(
      "created_time_after"
    );
    expect(emit).toHaveBeenCalledTimes(1);
    const [event, payload] = emit.mock.calls[0];
    expect(event).toBe("searchComplete");
    expect(payload.routeParams).toEqual({});
    expect(payload.searchFields).toBe(page.searchFields);
    expect(payload.dataList).toBe(page.dataList);
    expect(payload.res).toEqual(inlineResponse());
  });

  it("操作列按钮经延迟取值接入列渲染：按钮组就绪后取到默认按钮全集", async () => {
    const { page } = mountPage({
      props: {
        operationButtonsProps: {
          hideDetail: true,
          buttons: [{ code: "custom", text: "x" }]
        }
      }
    });
    await flush();

    expect(buttonCodes(page, "operationButtons")).toEqual([
      "update",
      "delete",
      "detail",
      "changeHistory",
      "custom"
    ]);
    // 页面级开关 hideDetail 把默认详情按钮收敛为静态 false
    const detail = page.operationButtons.value.find(
      button => button.code === "detail"
    );
    expect(detail?.show).toBe(false);
    expect(buttonCodes(page, "tableBarButtons")).toEqual([
      "checkStrictly",
      "create",
      "export",
      "import"
    ]);
    expect(page.viewedRowClassName).toBeUndefined();
  });

  it("localeName 透传基础列：展示名兜底按 localeName.key 查词条", async () => {
    const { page } = mountPage({ props: { localeName: "post" } });
    await flush();

    expect(mocks.te).toHaveBeenCalledWith("post.name");
    expect(page.listColumns.value[1].label).toBe("名称");
  });

  it("immediate=false：挂载不拉列表，改走分离的列 / 搜索字段请求", async () => {
    const list = vi.fn().mockResolvedValue(inlineResponse());
    const columns = vi.fn().mockResolvedValue({ data: [NAME_COLUMN] });
    const fields = vi
      .fn()
      .mockResolvedValue({ data: [{ key: "name", input_type: "input" }] });
    const { page } = mountPage({
      list,
      props: { immediate: false, api: { list, columns, fields } }
    });

    await flush();
    expect(list).not.toHaveBeenCalled();
    expect(columns).toHaveBeenCalledWith({});
    expect(fields).toHaveBeenCalledWith({});
    expect(page.listColumns.value.map(column => column._column?.key)).toEqual([
      SELECTION_COLUMN_KEY,
      "name",
      OPERATION_COLUMN_KEY
    ]);
  });

  it("路由参数承接：内联元数据装配后补一次带过滤的查询", async () => {
    mocks.route.query = { status: "1" };
    const list = vi.fn().mockResolvedValue(inlineResponse());
    const { emit } = mountPage({ list });

    await flush();
    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[0][0]).toEqual(
      expect.objectContaining({ with_meta: 1 })
    );
    expect(list.mock.calls[1][0]).toEqual(
      expect.objectContaining({ status: "1", ordering: "-created_time" })
    );
    // 首包回调提前结束：补查完成才发一次 searchComplete
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][1].routeParams).toEqual({ status: "1" });
  });
});

describe("usePlusPage 表头排序与表单动作（真实子 hook）", () => {
  it("表头排序写入搜索字段 ordering 并回到第一页刷新", async () => {
    const { page, list } = mountPage();
    await flush();

    page.handleSortChange({ prop: "name", order: "ascending" });
    expect(page.searchFields.value).toMatchObject({
      ordering: "name",
      page: 1
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(list.mock.calls[1][0]).toEqual(
      expect.objectContaining({ ordering: "name", page: 1 })
    );
  });

  it("排序回显 watch 随组件卸载停止", async () => {
    const { page, tableRef, app } = mountPage();
    await flush();
    const table = { sort: vi.fn(), clearSort: vi.fn() };
    tableRef.value = { getTableRef: () => table };

    page.handleSortChange({ prop: "name", order: "ascending" });
    await nextTick();
    await nextTick();
    expect(table.sort).toHaveBeenCalledWith("name", "ascending");

    app.unmount();
    apps.splice(apps.indexOf(app), 1);
    page.handleSortChange({ prop: "age", order: "descending" });
    await nextTick();
    await nextTick();
    expect(table.sort).toHaveBeenCalledTimes(1);
    expect(table.clearSort).not.toHaveBeenCalled();
  });

  it("编辑动作经基础列的表单列打开弹层", async () => {
    const { page } = mountPage();
    await flush();

    await page.handleAddOrEdit(false, { pk: 7 });
    expect(mocks.openDialogDrawer).toHaveBeenCalledTimes(1);
    const [dialog] = mocks.openDialogDrawer.mock.calls[0];
    expect(dialog.title).toBe("buttons.edit systemUser");
    expect(dialog.rawRow).toEqual({ pk: 7 });
    expect(
      dialog.rawColumns.map((column: { prop: string }) => column.prop)
    ).toEqual(["name"]);
    expect(Object.keys(dialog.rawFormProps.rules)).toEqual(["name"]);
  });
});
