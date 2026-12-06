// 必须位于首行：先登记模块替身，再加载页面壳组件
import "./pageShellMocks";
import { mount } from "@vue/test-utils";
import type { Component, Ref } from "vue";
import { nextTick, ref } from "vue";
import { ElAlert, ElButton, ElScrollbar, ElSpace } from "element-plus";
import { vi, type Mock } from "vitest";
import type { Composer } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import RePlusPage from "../index.vue";
import type { OperationButtonsRow } from "../components/ButtonOperation/src/types";
import { i18n } from "@/plugins/i18n";
import type { PageColumn } from "../utils/types";
import { pageShellEnv } from "./pageShellMocks";
import {
  ElPopconfirmStub,
  motionFadeStub,
  StubAdvancedFilterEntry,
  StubButtonOperation,
  StubPlusSearch,
  StubPureTable,
  StubSavedViews,
  StubTableBar
} from "./pageShellStubs";

/**
 * RePlusPage 页面壳（index.vue）挂载夹具 + 各 spec 共用的夹具与断言辅助。
 *
 * 守护对象是「模板把什么接给了谁」：数据/请求链路（usePlusPage）与依赖帧/观察者的
 * 几何组合式函数以可注入实现的替身顶替，子组件与三方表格/搜索组件换成可观察
 * props·插槽·事件的替身；框架态判定、回收站入口计算、元数据缺失警示等轻量逻辑
 * 保持真实，页面壳对它们的调用照常执行。
 */

type Fn = Mock;
type TreePropsShape = {
  hasChildren: string;
  children: string;
  checkStrictly: boolean;
};
type TableBarData = {
  size: string;
  dynamicColumns: PageColumn[];
  renderClass: string;
};

/** usePlusPage 的返回面（页面壳解构使用的全部成员） */
export interface PageShellState {
  t: (key: string, params?: Record<string, unknown>) => string;
  dataList: Ref<RecordType[]>;
  pageTitle: Ref<string>;
  treeProps: Ref<TreePropsShape>;
  listColumns: Ref<PageColumn[]>;
  selectedNum: Ref<number>;
  defaultValue: Ref<RecordType>;
  tableBarData: Ref<TableBarData>;
  searchFields: Ref<RecordType>;
  searchColumns: Ref<PageColumn[]>;
  loadingStatus: Ref<boolean>;
  loadError: Ref<string>;
  tablePagination: Ref<RecordType>;
  tableBarButtons: Ref<OperationButtonsRow[]>;
  operationButtons: Ref<OperationButtonsRow[]>;
  /** 批量删除按钮的加载态（true 时保持弹窗、只转按钮） */
  batchDeleteLoading: Ref<boolean>;
  viewedRowClassName: string;
  /** 几何替身的受控状态 */
  tableLayoutPending: Ref<boolean>;
  searchCardRef: Ref<HTMLElement | undefined>;
  onSearchCollapse: Fn;
  applySavedView: Fn;
  handleReset: Fn;
  handleSearch: Fn;
  getSelectPks: Fn;
  getPageColumn: Fn;
  handleGetData: Fn;
  handleAddOrEdit: Fn;
  handleManyDelete: Fn;
  handleSizeChange: Fn;
  handleFullscreen: Fn;
  onSelectionCancel: Fn;
  handleCurrentChange: Fn;
  handleTableBarChange: Fn;
  handleSelectionChange: Fn;
  handleSortChange: Fn;
}

/** 页面壳的词条经全局 i18n 实例解析（legacy: false，global 即 Composer） */
const translator = i18n.global as Composer;

const createState = (): PageShellState => ({
  t: (key, params) => translator.t(key, params ?? {}),
  dataList: ref([]),
  pageTitle: ref("用户管理"),
  treeProps: ref({
    hasChildren: "hasChildren",
    children: "children",
    checkStrictly: false
  }),
  listColumns: ref([]),
  selectedNum: ref(0),
  defaultValue: ref({}),
  tableBarData: ref({ size: "default", dynamicColumns: [], renderClass: "" }),
  searchFields: ref({}),
  searchColumns: ref([]),
  loadingStatus: ref(false),
  loadError: ref(""),
  tablePagination: ref({ total: 0, pageSize: 20, currentPage: 1 }),
  tableBarButtons: ref([]),
  operationButtons: ref([]),
  batchDeleteLoading: ref(false),
  viewedRowClassName: "row-viewed",
  tableLayoutPending: ref(false),
  searchCardRef: ref(),
  onSearchCollapse: vi.fn(),
  applySavedView: vi.fn(),
  handleReset: vi.fn(),
  handleSearch: vi.fn(),
  getSelectPks: vi.fn(),
  getPageColumn: vi.fn(),
  handleGetData: vi.fn(),
  handleAddOrEdit: vi.fn(),
  handleManyDelete: vi.fn(),
  handleSizeChange: vi.fn(),
  handleFullscreen: vi.fn(),
  onSelectionCancel: vi.fn(),
  handleCurrentChange: vi.fn(),
  handleTableBarChange: vi.fn(),
  handleSelectionChange: vi.fn(),
  handleSortChange: vi.fn()
});

let current: PageShellState = createState();

/**
 * 重建 usePlusPage 返回面并重新绑定各替身的实现。
 * 全局 afterEach 的 restoreAllMocks 只还原 spyOn，故实现由本函数显式复位。
 */
export function resetPageShellEnv(): PageShellState {
  const state = createState();
  current = state;
  const { usePlusPage, useTableLayout, useOperationContentWidth } =
    pageShellEnv();
  usePlusPage.mockImplementation(() => state);
  useTableLayout.mockImplementation(() => ({
    alignedOperationWidth: ref(0),
    tableLayoutPending: state.tableLayoutPending
  }));
  useOperationContentWidth.mockImplementation(() => ({
    operationContentWidth: ref(0),
    measure: vi.fn()
  }));
  pageShellEnv().useSearchCardCollapse.mockImplementation(() => ({
    searchCardRef: state.searchCardRef,
    onSearchCollapse: state.onSearchCollapse
  }));
  pageShellEnv().createApplySavedView.mockImplementation(
    () => state.applySavedView
  );
  return state;
}

/** 数据列（非框架注入列：驱动「元数据到达」判定） */
export const dataColumn = (
  prop: string,
  extra: Record<string, unknown> = {}
): PageColumn =>
  ({
    prop,
    label: prop,
    _column: { key: prop, label: prop, input_type: "string" },
    ...extra
  }) as PageColumn;

const mounted: Array<{ unmount: () => void }> = [];

/** 卸载本文件挂载过的全部实例（挂载到了 document.body，需手动清理） */
export function unmountPages() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}

export interface MountPageOptions {
  /** 传给页面壳的 props（auth / api / pageHead / 各透传面 …） */
  props?: Record<string, unknown>;
  /** 页面提供的插槽（列插槽 / barButtons / extOperation） */
  slots?: Record<string, unknown>;
  /** 移动端视口：搜索区折叠阈值的另一分支 */
  mobile?: boolean;
}

export async function mountPage(options: MountPageOptions = {}) {
  pageShellEnv().mobile = options.mobile ?? false;
  const wrapper = mount(RePlusPage as Component, {
    props: options.props,
    slots: options.slots,
    global: {
      plugins: [i18n],
      components: { ElAlert, ElButton, ElScrollbar, ElSpace },
      stubs: { "el-popconfirm": ElPopconfirmStub },
      directives: { "motion-fade": motionFadeStub }
    },
    attachTo: document.body
  });
  mounted.push(wrapper);
  await nextTick();

  return {
    wrapper,
    page: current,
    /** 首个指定角色的替身根节点 */
    stub: (name: string) => wrapper.find(`[data-stub="${name}"]`),
    /** 同角色的全部替身根节点（按钮组在工具栏与操作列各一个） */
    all: (name: string) => wrapper.findAll(`[data-stub="${name}"]`),
    table: () => wrapper.findComponent(StubPureTable),
    bar: () => wrapper.findComponent(StubTableBar),
    search: () => wrapper.findComponent(StubPlusSearch),
    operationButtons: () => wrapper.findAllComponents(StubButtonOperation),
    advancedFilter: () => wrapper.findComponent(StubAdvancedFilterEntry),
    savedViews: () => wrapper.findComponent(StubSavedViews)
  };
}

/** 元素携带的组件作用域属性名（scoped 样式按它命中）；无则返回空串 */
export const scopeAttrOf = (element: Element) =>
  Array.from(element.attributes).find(attr => attr.name.startsWith("data-v-"))
    ?.name ?? "";

export { nextTick };
