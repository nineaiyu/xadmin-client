import { afterEach, describe, expect, it } from "vitest";
import { h, nextTick } from "vue";
import type { OperationButtonsRow } from "../components/ButtonOperation/src/types";
import {
  dataColumn,
  mountPage,
  resetPageShellEnv,
  unmountPages
} from "./pageShellHarness";
import { pageShellEnv } from "./pageShellMocks";
import { StubButtonOperation, StubRecycleBin } from "./pageShellStubs";

afterEach(() => {
  unmountPages();
  resetPageShellEnv();
});

const LIST_AUTH = { auth: { list: true }, api: {} };

/** 以就绪态挂载并返回本轮状态（可叠加 props） */
const mountReady = async (extra: Record<string, unknown> = {}) => {
  const page = resetPageShellEnv();
  const shell = await mountPage({ props: { ...LIST_AUTH, ...extra } });
  return { page, shell };
};

/** 元素在文档中的先后（按钮区条目顺序即布局顺序） */
const precedes = (left: Element, right: Element) =>
  Boolean(
    left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING
  );

describe("RePlusPage 页面壳：工具栏", () => {
  it("工具栏接线：列 / 刷新态 / 透传面，与 refresh·change·fullscreen 事件", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        pureTableBarProps: { tableKey: "k1", isExpandAll: true }
      }
    });
    const columns = [dataColumn("name"), dataColumn("status")];
    page.listColumns.value = columns;
    page.loadingStatus.value = true;
    await nextTick();

    const bar = shell.bar();
    expect(bar.props("columns")).toBe(page.listColumns.value);
    expect(bar.props("refreshLoading")).toBe(true);
    expect(bar.props("tableKey")).toBe("k1");
    expect(bar.props("isExpandAll")).toBe(true);

    const payload = { dynamicColumns: columns, size: "small", renderClass: "" };
    bar.vm.$emit("refresh");
    bar.vm.$emit("change", payload);
    bar.vm.$emit("fullscreen", true);
    expect(page.handleGetData).toHaveBeenCalledTimes(1);
    // change 载荷原对象上抛（不复制、不改写）
    expect(page.handleTableBarChange.mock.calls[0][0]).toBe(payload);
    expect(page.handleFullscreen).toHaveBeenCalledWith(true);
  });

  it("工具栏不承载表格：默认插槽为空（表格是它的同级节点）", async () => {
    const { shell } = await mountReady();
    expect(shell.stub("bar-default").element.childElementCount).toBe(0);
    // 工具栏与表格同在表格卡内、互不嵌套
    const card = shell.wrapper.find(".re-plus-table-card").element;
    expect(card.contains(shell.stub("table-bar").element)).toBe(true);
    expect(
      shell.stub("table-bar").element.contains(shell.stub("pure-table").element)
    ).toBe(false);
  });

  it("标题：页面头关闭时显示路由标题，显式 title 优先；页面头开启且未传 title 时不重复渲染", async () => {
    const routeTitle = await mountReady();
    expect(routeTitle.shell.stub("bar-title").find("p").text()).toBe(
      "用户管理"
    );

    const explicit = await mountReady({ title: "自定义标题" });
    expect(explicit.shell.stub("bar-title").find("p").text()).toBe(
      "自定义标题"
    );

    const pageHead = await mountReady({ pageHead: true });
    expect(pageHead.shell.stub("bar-title").find("p").exists()).toBe(false);

    const both = await mountReady({ pageHead: true, title: "自定义标题" });
    expect(both.shell.stub("bar-title").find("p").text()).toBe("自定义标题");
  });

  it("选中态条：未选中不渲染；选中后显示数量，取消交给数据链路", async () => {
    const { page, shell } = await mountReady();
    expect(shell.stub("bar-title").find(".text-fg-subtle").exists()).toBe(
      false
    );

    page.selectedNum.value = 3;
    await nextTick();
    expect(shell.stub("bar-title").find(".text-fg-subtle").text()).toBe(
      "已选 3 项"
    );
    const cancel = shell.stub("bar-title").find("button");
    expect(cancel.text()).toBe("取消");
    await cancel.trigger("click");
    expect(page.onSelectionCancel).toHaveBeenCalledTimes(1);

    page.selectedNum.value = 0;
    await nextTick();
    expect(shell.stub("bar-title").find("button").exists()).toBe(false);
  });

  it("批量删除：未选中或无 batchDestroy 权限不渲染", async () => {
    const noAuth = await mountReady();
    noAuth.page.selectedNum.value = 2;
    await nextTick();
    expect(noAuth.shell.stub("popconfirm-reference").exists()).toBe(false);

    const noneSelected = await mountReady({
      auth: { list: true, batchDestroy: true }
    });
    expect(noneSelected.shell.stub("popconfirm-reference").exists()).toBe(
      false
    );
  });

  it("批量删除：确认文案带选中数；按钮为危险态、加载时转圈顶替图标；确认后交给数据链路", async () => {
    const { page, shell } = await mountReady({
      auth: { list: true, batchDestroy: true }
    });
    page.selectedNum.value = 2;
    await nextTick();

    const reference = shell.stub("popconfirm-reference");
    expect(reference.attributes("data-title")).toBe(
      "确定批量删除 2 条数据吗？"
    );
    const button = reference.find("button");
    expect(button.text()).toBe("批量删除");
    expect(button.classes()).toContain("el-button--danger");
    expect(button.classes()).toContain("is-plain");
    expect(button.find("[data-stub='icon-delete']").exists()).toBe(true);

    // 加载态跟随数据链路；按钮加载中由转圈图标顶替传入的图标
    page.batchDeleteLoading.value = true;
    await nextTick();
    expect(button.classes()).toContain("is-loading");
    expect(button.find("[data-stub='icon-delete']").exists()).toBe(false);

    await shell.stub("popconfirm-confirm").trigger("click");
    expect(page.handleManyDelete).toHaveBeenCalledTimes(1);

    page.batchDeleteLoading.value = false;
    await nextTick();
    expect(button.classes()).not.toContain("is-loading");
    expect(button.find("[data-stub='icon-delete']").exists()).toBe(true);
  });

  it("高级筛选入口：开启且有 list 权限才渲染", async () => {
    const off = await mountReady();
    expect(off.shell.advancedFilter().exists()).toBe(false);

    const noList = await mountReady({
      auth: { batchDestroy: true },
      advancedFilter: true
    });
    expect(noList.shell.advancedFilter().exists()).toBe(false);
  });

  it("高级筛选入口：条件经 v-model 写回检索条件，列取工具栏列，应用后触发查询", async () => {
    const { page, shell } = await mountReady({
      auth: { list: true },
      advancedFilter: true
    });
    const columns = [dataColumn("name")];
    page.searchFields.value = { name__icontains: "a" };
    page.tableBarData.value.dynamicColumns = columns;
    await nextTick();

    const entry = shell.advancedFilter();
    expect(entry.props("modelValue")).toEqual({ name__icontains: "a" });
    expect(entry.props("columns")).toEqual(columns);

    entry.vm.$emit("update:modelValue", { status__exact: 1 });
    expect(page.searchFields.value).toEqual({ status__exact: 1 });
    entry.vm.$emit("applied");
    expect(page.handleSearch).toHaveBeenCalledTimes(1);
  });

  it("我的视图：开启且有 list 权限才渲染；套用交给 createApplySavedView 的返回函数", async () => {
    const off = await mountReady();
    expect(off.shell.savedViews().exists()).toBe(false);

    const noList = await mountReady({
      auth: { batchDestroy: true },
      savedViews: true
    });
    expect(noList.shell.savedViews().exists()).toBe(false);

    const { page, shell } = await mountReady({ savedViews: true });
    expect(pageShellEnv().createApplySavedView).toHaveBeenCalledWith({
      searchFields: page.searchFields,
      tablePagination: page.tablePagination,
      reload: page.handleGetData
    });

    const columns = [dataColumn("name")];
    page.searchFields.value = { kw: "x" };
    page.listColumns.value = columns;
    page.tableBarData.value.dynamicColumns = columns;
    await nextTick();
    const views = shell.savedViews();
    expect(views.props("conditions")).toEqual({ kw: "x" });
    expect(views.props("ready")).toBe(true);
    expect(views.props("columns")).toEqual(columns);

    views.vm.$emit("apply", { kw: "y" });
    expect(page.applySavedView).toHaveBeenCalledWith({ kw: "y" });
  });

  it("工具栏按钮组：显示上限 99，透传按钮组配置，点击对外透传", async () => {
    const { page, shell } = await mountReady({
      tableBarButtonsProps: { size: "small", width: 200, hideDetail: true }
    });
    page.tableBarButtons.value = [
      { code: "export" },
      { code: "import" }
    ] as OperationButtonsRow[];
    await nextTick();

    const toolbar = shell.bar().findComponent(StubButtonOperation);
    expect(toolbar.exists()).toBe(true);
    expect(toolbar.attributes("data-show-number")).toBe("99");
    expect(toolbar.attributes("data-size")).toBe("small");
    expect(toolbar.attributes("data-width")).toBe("200");
    expect(toolbar.attributes("data-hide-detail")).toBe("true");
    expect(toolbar.attributes("data-codes")).toBe("export|import");

    const data = { code: "export" };
    toolbar.vm.$emit("clickAction", data);
    expect(shell.wrapper.emitted("tableBarClickAction")).toEqual([[data]]);
  });

  it("回收站：开启且有 recycleList 权限才渲染", async () => {
    const off = await mountReady();
    expect(off.shell.stub("recycle-bin").exists()).toBe(false);

    const noAuth = await mountReady({ recycleBin: true });
    expect(noAuth.shell.stub("recycle-bin").exists()).toBe(false);
  });

  it("回收站：列为「有 prop 的非注入列」的精简投影；权限与变更刷新照常接线", async () => {
    const page = resetPageShellEnv();
    const api = { recycleList: () => undefined };
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        auth: { list: true, recycleList: true, recycleRestore: true },
        api,
        recycleBin: true,
        localeName: "User"
      }
    });
    page.listColumns.value = [
      dataColumn(""),
      dataColumn("name"),
      // 操作列（框架注入，key = operation）不进回收站
      dataColumn("ops", {
        _column: { key: "operation", label: "操作", input_type: "string" }
      })
    ];
    await nextTick();

    const bin = shell.stub("recycle-bin");
    expect(bin.attributes("data-has-api")).toBe("true");
    expect(bin.attributes("data-locale-name")).toBe("User");
    expect(bin.attributes("data-columns")).toBe("name");
    expect(bin.attributes("data-can-restore")).toBe("true");
    expect(bin.attributes("data-can-purge")).toBe("false");

    shell.wrapper.findComponent(StubRecycleBin).vm.$emit("changed");
    expect(page.handleGetData).toHaveBeenCalledTimes(1);
  });

  it("回收站自定义列：数组原样交给抽屉", async () => {
    const { shell } = await mountReady({
      auth: { list: true, recycleList: true },
      recycleBin: [
        { prop: "pk", label: "主键" },
        { prop: "deleted_at", label: "删除时间" }
      ]
    });
    expect(shell.stub("recycle-bin").attributes("data-columns")).toBe(
      "主键|删除时间"
    );
  });

  it("barButtons 插槽透传到按钮区", async () => {
    resetPageShellEnv();
    const shell = await mountPage({
      props: LIST_AUTH,
      slots: {
        barButtons: () => h("button", { "data-probe": "bar-buttons" }, "导入")
      }
    });
    expect(
      shell.stub("bar-buttons").find("[data-probe='bar-buttons']").exists()
    ).toBe(true);
  });

  it("按钮区条目顺序：批量删除 → 高级筛选 → 我的视图 → 按钮组 → 回收站 → 页面自定义", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({
      props: {
        ...LIST_AUTH,
        auth: {
          list: true,
          batchDestroy: true,
          recycleList: true,
          recycleRestore: true
        },
        recycleBin: true,
        advancedFilter: true,
        savedViews: true
      },
      slots: {
        barButtons: () => h("button", { "data-probe": "bar-buttons" }, "导入")
      }
    });
    page.selectedNum.value = 1;
    await nextTick();

    const nodes = [
      shell.stub("popconfirm-reference").element,
      shell.stub("advanced-filter").element,
      shell.stub("saved-views").element,
      shell.bar().findComponent(StubButtonOperation).element,
      shell.stub("recycle-bin").element,
      shell.wrapper.find("[data-probe='bar-buttons']").element
    ];
    for (let index = 0; index < nodes.length - 1; index += 1) {
      expect(precedes(nodes[index], nodes[index + 1])).toBe(true);
    }
  });
});
