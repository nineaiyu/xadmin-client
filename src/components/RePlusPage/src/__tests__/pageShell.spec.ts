import { afterEach, describe, expect, it, vi } from "vitest";
import { nextTick } from "vue";
import {
  dataColumn,
  mountPage,
  resetPageShellEnv,
  unmountPages
} from "./pageShellHarness";
import { pageShellEnv } from "./pageShellMocks";
import { tableApiHolder } from "./pageShellStubs";

afterEach(() => {
  unmountPages();
  resetPageShellEnv();
});

const LIST_AUTH = { auth: { list: true }, api: {} };
/** 提供 fields 端点的 api（搜索卡片的渲染条件） */
const WITH_FIELDS = { ...LIST_AUTH, api: { fields: () => undefined } };

describe("RePlusPage 页面壳：框架态", () => {
  it("legacy 策略下无 list 权限：整页不渲染", async () => {
    resetPageShellEnv();
    const shell = await mountPage({
      props: { statePolicy: "legacy", auth: {}, api: {} }
    });
    expect(shell.wrapper.find(".re-plus-page").exists()).toBe(false);
  });

  it("legacy 策略下请求失败仍渲染表格（失败仅由请求层提示）", async () => {
    const page = resetPageShellEnv();
    page.loadError.value = "500";
    const shell = await mountPage({
      props: { statePolicy: "legacy", ...LIST_AUTH }
    });
    expect(shell.stub("page-state").exists()).toBe(false);
    expect(shell.stub("pure-table").exists()).toBe(true);
  });

  it("无 list 权限：拒绝态，不渲染表格卡", async () => {
    resetPageShellEnv();
    const shell = await mountPage({ props: { auth: {}, api: {} } });
    const state = shell.stub("page-state");
    expect(state.attributes("data-state")).toBe("denied");
    expect(state.attributes("data-can-reset")).toBe("false");
    expect(shell.wrapper.find(".re-plus-table-card").exists()).toBe(false);
    expect(shell.stub("pure-table").exists()).toBe(false);
  });

  it("请求失败：错误态带重试与重置筛选，不渲染表格卡", async () => {
    const page = resetPageShellEnv();
    page.loadError.value = "500";
    const shell = await mountPage({ props: LIST_AUTH });
    const state = shell.stub("page-state");
    expect(state.attributes("data-state")).toBe("error");
    expect(state.attributes("data-error-detail")).toBe("500");
    expect(state.attributes("data-can-reset")).toBe("true");
    expect(shell.wrapper.find(".re-plus-table-card").exists()).toBe(false);

    await shell.stub("page-state-retry").trigger("click");
    await shell.stub("page-state-reset").trigger("click");
    expect(page.handleGetData).toHaveBeenCalledTimes(1);
    expect(page.handleReset).toHaveBeenCalledTimes(1);
  });

  it("错误随状态流转：失败进入错误态，恢复后回到表格", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    expect(shell.stub("page-state").exists()).toBe(false);

    page.loadError.value = "502";
    await nextTick();
    expect(shell.stub("page-state").attributes("data-state")).toBe("error");
    expect(shell.stub("pure-table").exists()).toBe(false);

    page.loadError.value = "";
    await nextTick();
    expect(shell.stub("page-state").exists()).toBe(false);
    expect(shell.stub("pure-table").exists()).toBe(true);
  });

  it("全屏态类名经 tableBarData.renderClass 落在表格卡上", async () => {
    const page = resetPageShellEnv();
    page.tableBarData.value.renderClass = "re-plus-table-card--fullscreen";
    const shell = await mountPage({ props: LIST_AUTH });
    expect(shell.wrapper.find(".re-plus-table-card").classes()).toContain(
      "re-plus-table-card--fullscreen"
    );
  });
});

describe("RePlusPage 页面壳：元数据缺失警示", () => {
  it("请求完成 1.5s 后列元数据仍未到达：渲染降级提示条，元数据到达后清除", async () => {
    vi.useFakeTimers();
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const page = resetPageShellEnv();
      const shell = await mountPage({ props: LIST_AUTH });

      page.loadingStatus.value = true;
      await nextTick();
      page.loadingStatus.value = false;
      await nextTick();
      vi.advanceTimersByTime(1499);
      await nextTick();
      expect(shell.wrapper.find("[data-table-a11y-desc]").exists()).toBe(false);

      vi.advanceTimersByTime(1);
      await nextTick();
      // 标记属性挂在提示条根节点（测试工具把过渡换成替身时落在其外层）
      const marked = shell.wrapper.find("[data-table-a11y-desc]");
      const alert = marked.classes().includes("el-alert")
        ? marked
        : marked.find(".el-alert");
      expect(alert.exists()).toBe(true);
      expect(alert.classes()).toContain("el-alert--error");
      expect(alert.text()).toContain("页面列配置加载失败");
      expect(alert.find(".el-alert__close-btn").exists()).toBe(false);
      expect(errorSpy).toHaveBeenCalledTimes(1);

      page.listColumns.value = [dataColumn("name")];
      await nextTick();
      expect(shell.wrapper.find("[data-table-a11y-desc]").exists()).toBe(false);
    } finally {
      errorSpy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("元数据先于请求完成到达：不弹警示", async () => {
    vi.useFakeTimers();
    try {
      const page = resetPageShellEnv();
      const shell = await mountPage({ props: LIST_AUTH });
      page.listColumns.value = [dataColumn("name")];
      page.loadingStatus.value = true;
      await nextTick();
      page.loadingStatus.value = false;
      await nextTick();
      vi.advanceTimersByTime(3000);
      await nextTick();
      expect(shell.wrapper.find("[data-table-a11y-desc]").exists()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("RePlusPage 页面壳：页面头", () => {
  it("缺省不渲染页面头（标题由表格卡内工具栏承载）", async () => {
    resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    expect(shell.wrapper.find(".page-head").exists()).toBe(false);
  });

  it("开启后：标题取 title、缺省回落路由标题；空副标题不渲染", async () => {
    resetPageShellEnv();
    const plain = await mountPage({ props: { ...LIST_AUTH, pageHead: true } });
    const head = plain.wrapper.find(".page-head");
    expect(head.find(".page-head__title").text()).toBe("用户管理");
    expect(head.find(".page-head__title").attributes("title")).toBe("用户管理");
    expect(head.find(".page-head__subtitle").exists()).toBe(false);

    const titled = await mountPage({
      props: {
        ...LIST_AUTH,
        pageHead: true,
        title: "自定义标题",
        pageSubtitle: "数据范围说明"
      }
    });
    const full = titled.wrapper.find(".page-head");
    expect(full.find(".page-head__title").text()).toBe("自定义标题");
    expect(full.find(".page-head__subtitle").text()).toBe("数据范围说明");
  });
});

describe("RePlusPage 页面壳：搜索卡片", () => {
  it("api 未提供 fields 时不渲染搜索卡片，卡片引用保持为空", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: { ...LIST_AUTH, api: {} } });
    expect(shell.wrapper.find(".re-plus-search-card").exists()).toBe(false);
    expect(shell.stub("plus-search").exists()).toBe(false);
    expect(page.searchCardRef.value).toBeUndefined();
  });

  it("元数据到达前卡片占位（--pending），表格列到达后撤掉", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS });
    const card = () => shell.wrapper.find(".re-plus-search-card");
    expect(card().classes()).toContain("re-plus-search-card--pending");

    page.listColumns.value = [dataColumn("name")];
    await nextTick();
    expect(card().classes()).not.toContain("re-plus-search-card--pending");
  });

  it("搜索列到达同样解除占位（与表格列分属两条请求链路）", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS });
    page.searchColumns.value = [dataColumn("kw")];
    await nextTick();
    expect(shell.wrapper.find(".re-plus-search-card").classes()).not.toContain(
      "re-plus-search-card--pending"
    );
  });

  it("PlusSearch 接线：列 / 默认值深拷贝 / 加载态 / 栅格参数与透传面", async () => {
    const page = resetPageShellEnv();
    const defaults = { status: 1 };
    page.defaultValue.value = defaults;
    page.searchColumns.value = [dataColumn("kw")];
    page.loadingStatus.value = true;
    const shell = await mountPage({
      props: {
        ...WITH_FIELDS,
        plusSearchProps: { collapseTransition: false }
      }
    });

    const search = shell.search();
    expect(search.props("columns")).toBe(page.searchColumns.value);
    expect(search.props("defaultValues")).toEqual(defaults);
    expect(search.props("defaultValues")).not.toBe(defaults);
    expect(search.props("searchLoading")).toBe(true);
    expect(search.props("colProps")).toEqual({
      xs: 24,
      sm: 12,
      md: 8,
      lg: 8,
      xl: 6
    });
    expect(search.props("rowProps")).toEqual({ gutter: 24 });
    // 桌面端初始即按「2 筛选项 + 操作列同行」渲染（容器实测后按 ≥660px 判档）；
    // jsdom 无布局，保持初始档位
    expect(search.props("showNumber")).toBe(2);
    expect(search.props("needValidate")).toBe(true);
    expect(search.props("labelWidth")).toBe("100px");
    // plusSearchProps 的非 prop 项落到组件根节点属性上
    expect(shell.stub("plus-search").attributes("collapsetransition")).toBe(
      "false"
    );
  });

  it("移动端折叠阈值为 1 行", async () => {
    resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS, mobile: true });
    expect(shell.search().props("showNumber")).toBe(1);
  });

  it("检索事件：查询 / 回车 / 重置直通；列类型变化仅对选择类控件自动查询", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS });
    const search = shell.search();

    search.vm.$emit("search");
    await shell.stub("plus-search").trigger("keyup.enter");
    expect(page.handleSearch).toHaveBeenCalledTimes(2);

    search.vm.$emit("reset");
    expect(page.handleReset).toHaveBeenCalledTimes(1);

    for (const valueType of [
      "select",
      "date-picker",
      "time-picker",
      "time-select"
    ]) {
      search.vm.$emit("change", {}, { valueType });
    }
    expect(page.handleSearch).toHaveBeenCalledTimes(6);

    search.vm.$emit("change", {}, { valueType: "input" });
    search.vm.$emit("change", {}, {});
    expect(page.handleSearch).toHaveBeenCalledTimes(6);
  });

  it("非回车按键不触发查询", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS });
    await shell.stub("plus-search").trigger("keyup", { key: "a" });
    expect(page.handleSearch).not.toHaveBeenCalled();
  });

  it("折叠过渡：卡片元素引用与 collapse 事件交给 useSearchCardCollapse", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: WITH_FIELDS });
    expect(page.searchCardRef.value).toBe(
      shell.wrapper.find(".re-plus-search-card").element
    );

    shell.search().vm.$emit("collapse", false);
    expect(page.onSearchCollapse).toHaveBeenCalledWith(false);
  });
});

describe("RePlusPage 页面壳：对外契约", () => {
  it("usePlusPage 收到组件 emit 与表格引用；searchComplete / selectionChange 经它对外发出", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    const [emit, tableRef] = pageShellEnv().usePlusPage.mock.calls[0];

    // 表格引用是 pure-table 的暴露代理（数据链路经它调 getTableRef / setAdaptive）
    expect(Object.keys(tableRef.value).sort()).toEqual([
      "getTableRef",
      "setAdaptive"
    ]);
    expect(tableRef.value.getTableRef()).toBe(tableApiHolder.current);

    const payload = { routeParams: {}, searchFields: page.searchFields };
    emit("searchComplete", payload);
    emit("selectionChange", [{ pk: 1 }]);
    expect(shell.wrapper.emitted("searchComplete")).toEqual([[payload]]);
    expect(shell.wrapper.emitted("selectionChange")).toEqual([[[{ pk: 1 }]]]);
  });

  it("暴露面：数据与检索条件为同一引用，getTableRef 返回表格实例，数据链路方法原样暴露", async () => {
    const page = resetPageShellEnv();
    const shell = await mountPage({ props: LIST_AUTH });
    // 原始暴露对象（defineExpose 的成员，引用未解包）
    const exposed = shell.wrapper.vm.$.exposed as Record<string, unknown>;

    const tableRef = pageShellEnv().usePlusPage.mock.calls[0][1];
    expect(exposed.dataList).toBe(page.dataList);
    expect(exposed.searchFields).toBe(page.searchFields);
    // getTableRef 返回的正是数据链路持有的那个表格引用
    expect((exposed.getTableRef as () => unknown)()).toBe(tableRef.value);
    for (const name of [
      "getSelectPks",
      "getPageColumn",
      "handleGetData",
      "handleAddOrEdit"
    ] as const) {
      expect(exposed[name]).toBe(page[name]);
    }
  });
});
