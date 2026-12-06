// 必须位于首行：先登记环境替身，再加载组件模块
import "./tableBarMocks";
import { mount } from "@vue/test-utils";
import type {
  App,
  Component,
  CSSProperties,
  DirectiveBinding,
  ObjectDirective,
  Plugin
} from "vue";
import { defineComponent, h, nextTick, reactive, type VNode } from "vue";
import {
  ElButton,
  ElCheckbox,
  ElCheckboxGroup,
  ElScrollbar,
  ElSpace
} from "element-plus";
import PureTableBar from "../src/bar";
import type { TableColumnLike } from "../src/utils";
import IconifyIconOffline from "@/components/ReIcon/src/iconifyIconOffline";
import { tableBarEnv } from "./tableBarMocks";
import { i18n } from "@/plugins/i18n";

/**
 * RePureTableBar 挂载工具栏 + 各 spec 共用的夹具与断言辅助。
 *
 * 勾选框、按钮走真实 Element Plus——全选 / 半选态与 `label`·`value` 语义正是
 * 列设置的成事之处，用替身会测不到接线；气泡与下拉依赖 popper 定位、惰性
 * 渲染与 teleport，jsdom 下改为常驻内联的替身，只保留 props / 插槽契约。
 */

type TippyValue = string | { content?: string };

const writeTippy = (el: HTMLElement, binding: DirectiveBinding<TippyValue>) => {
  el.dataset.tippy =
    typeof binding.value === "string"
      ? binding.value
      : (binding.value?.content ?? "");
};

/** v-tippy 替身：提示文案写到 data-tippy，供断言可访问提示 */
const tippyStub: ObjectDirective<HTMLElement, TippyValue> = {
  mounted: writeTippy,
  updated: writeTippy
};

const ElPopoverStub = defineComponent({
  name: "ElPopover",
  props: {
    placement: { type: String, default: "" },
    width: { type: [String, Number], default: "" },
    trigger: { type: String, default: "" },
    popperStyle: { type: Object, default: () => ({}) }
  },
  setup(props, { slots }) {
    return () => (
      <div
        class="stub-popover"
        data-placement={props.placement}
        data-trigger={props.trigger}
        data-width={String(props.width)}
        data-popper-style={JSON.stringify(props.popperStyle)}
      >
        <div class="stub-popover__reference">{slots.reference?.()}</div>
        <div class="stub-popover__content">{slots.default?.()}</div>
      </div>
    );
  }
});

const ElDropdownStub = defineComponent({
  name: "ElDropdown",
  props: { trigger: { type: String, default: "" } },
  setup(props, { slots }) {
    return () => (
      <div class="stub-dropdown" data-trigger={props.trigger}>
        <div class="stub-dropdown__trigger">{slots.default?.()}</div>
        {slots.dropdown?.()}
      </div>
    );
  }
});

const ElDropdownMenuStub = defineComponent({
  name: "ElDropdownMenu",
  setup(_props, { slots }) {
    return () => <div class="stub-dropdown-menu">{slots.default?.()}</div>;
  }
});

/** onClick 未声明进 emits，原样透传为根节点原生监听（与 EP 的 click 事件等效） */
const ElDropdownItemStub = defineComponent({
  name: "ElDropdownItem",
  setup(_props, { slots, attrs }) {
    return () => (
      <div class="stub-dropdown-item" style={attrs.style as CSSProperties}>
        {slots.default?.()}
      </div>
    );
  }
});

/* ---------------------------------- 夹具 ---------------------------------- */

/** 基础列：三列，无默认隐藏 / 固定 */
export const defaultColumns = (): TableColumnList => [
  { label: "名称", prop: "name" },
  { label: "状态", prop: "status" },
  { label: "备注", prop: "remark" }
];

/** 钉列图标的可访问名 / 提示文案 */
export const PIN_LEFT = "固定在左边";
export const PIN_RIGHT = "固定在右边";
export const UNPIN = "取消固定";

/** 树形表格实例替身：记录展开 / 折叠调用（三层嵌套行 + 一个平级行） */
export function createTableRef() {
  type Row = { id: string; children?: Row[] };
  const calls: Array<[string, boolean]> = [];
  const rows: Row[] = [
    { id: "a", children: [{ id: "a-1", children: [{ id: "a-1-1" }] }] },
    { id: "b" }
  ];
  return {
    calls,
    ref: {
      size: "default",
      data: rows,
      toggleRowExpansion: (row: Row, expanded?: boolean) => {
        calls.push([row.id, expanded ?? true]);
      }
    }
  };
}

/* ---------------------------------- 挂载 ---------------------------------- */

/**
 * 注入 `$storage`（响应式存储的全局挂载点，useGlobal 自 globalProperties 读取）。
 * test-utils 的 `mocks` 只挂到组件实例上，到不了 globalProperties，故用插件。
 */
const createStoragePlugin = (uiSize: string): Plugin => ({
  install(app: App) {
    const storage: ResponsiveStorage = {
      locale: {},
      layout: {},
      configure: { uiSize }
    };
    app.config.globalProperties.$storage = storage;
  }
});

export interface TableBarSlotScope {
  size: string;
  dynamicColumns: TableColumnLike[];
}

export interface TableBarChangePayload {
  dynamicColumns: TableColumnLike[];
  size: string;
  renderClass: string;
}

export interface MountTableBarOptions {
  columns?: TableColumnList;
  /** 透传给组件的其余 props（tableRef / title / isExpandAll / refreshLoading …） */
  props?: Record<string, unknown>;
  /** 默认插槽（表格）；传 false 表示工具栏独立使用 */
  table?: boolean;
  /** 全局界面密度偏好（$storage.configure.uiSize） */
  uiSize?: string;
  slots?: { title?: () => VNode; buttons?: () => VNode };
}

const mounted: Array<{ unmount: () => void }> = [];

/** 卸载本文件挂载过的全部实例（挂载到了 document.body，需手动清理） */
export function unmountTableBars() {
  while (mounted.length > 0) mounted.pop()?.unmount();
}

export async function mountTableBar(options: MountTableBarOptions = {}) {
  const {
    columns = defaultColumns(),
    props = {},
    table = true,
    uiSize = "default",
    slots = {}
  } = options;
  const tableScopes: TableBarSlotScope[] = [];

  const wrapper = mount(PureTableBar as Component, {
    // 列以响应式数组传入：与列表页一致（listColumns 是 ref，其值经 toReactive 包装），
    // 组件对列的侦测因此能观察到就地增删
    props: { columns: reactive(columns), ...props },
    slots: {
      ...slots,
      ...(table
        ? {
            default: (scope: TableBarSlotScope) => {
              tableScopes.push({
                size: scope.size,
                dynamicColumns: scope.dynamicColumns
              });
              return h("div", { class: "stub-table" });
            }
          }
        : {})
    },
    global: {
      plugins: [createStoragePlugin(uiSize), i18n],
      components: {
        ElButton,
        ElCheckbox,
        ElCheckboxGroup,
        ElScrollbar,
        ElSpace,
        IconifyIconOffline
      },
      stubs: {
        "el-popover": ElPopoverStub,
        "el-dropdown": ElDropdownStub,
        "el-dropdown-menu": ElDropdownMenuStub,
        "el-dropdown-item": ElDropdownItemStub
      },
      directives: { tippy: tippyStub }
    },
    attachTo: document.body
  });
  mounted.push(wrapper);
  await nextTick();

  /** change 事件载荷序列（按发出顺序） */
  const changes = () =>
    (wrapper.emitted("change") ?? []) as TableBarChangePayload[][];
  const columnRows = () =>
    wrapper.findAll<HTMLElement>(".stub-popover__content .el-space__item");

  return {
    wrapper,
    tableScopes,
    changes,
    /** 最近一次 change 载荷 */
    lastChange: () => changes().at(-1)?.[0],
    /** 按可访问名定位工具栏图标 / 钉列图标 */
    byLabel: (label: string) =>
      wrapper.find<HTMLElement>(`[aria-label="${label}"]`),
    /** 勾选框原生 input：下标 0 为「列展示」全选框，其余按面板行序 */
    checkboxInputs: () =>
      wrapper.findAll<HTMLInputElement>("input.el-checkbox__original"),
    /** 按列 label 定位面板中的勾选框 */
    columnCheckbox: (label: string) =>
      wrapper.find<HTMLInputElement>(
        `input.el-checkbox__original[value="${label}"]`
      ),
    /** 列设置面板中每列一行的容器 */
    columnRows,
    /** 面板第 index 行的钉列图标：[左固定, 右固定] */
    pinIcons: (index: number) => columnRows()[index].findAll<SVGElement>("svg"),
    /** 面板第 index 行的拖拽手柄 */
    dragHandle: (index: number) =>
      columnRows()[index].find<HTMLElement>(".drag-btn"),
    resetButton: () =>
      wrapper.find<HTMLButtonElement>(".stub-popover__content .el-button"),
    densityItems: () => wrapper.findAll<HTMLElement>(".stub-dropdown-item"),
    /**
     * 根容器的类名列表。组件以 Fragment 为根，wrapper 根是片段锚点（文本节点），
     * `wrapper.classes()` 恒为空，须经工具栏行下钻到真正的容器 div。
     */
    rootClassList: () =>
      Array.from(
        wrapper.find<HTMLElement>(".flex-bc").element.parentElement
          ?.classList ?? []
      )
  };
}

export type TableBarHarness = Awaited<ReturnType<typeof mountTableBar>>;

/* ------------------------------- 断言辅助函数 ------------------------------- */

type Columns = TableColumnLike[];

/** 列 label 序列 */
export const columnLabels = (columns: Columns) =>
  columns.map(column => String(column.label));

/** 列显隐序列（仅 hide === true 记为隐藏） */
export const columnHidden = (columns: Columns) =>
  columns.map(column => column.hide === true);

/** change 载荷中的列 label / 显隐 / 固定序列 */
export const changeLabels = (payload: TableBarChangePayload | undefined) =>
  columnLabels(payload?.dynamicColumns ?? []);

export const changeHidden = (payload: TableBarChangePayload | undefined) =>
  columnHidden(payload?.dynamicColumns ?? []);

export const fixedOf = (payload: TableBarChangePayload | undefined) =>
  payload?.dynamicColumns.map(column => column.fixed);

/** 表格默认插槽最近一次收到的列显隐序列 */
export const scopeHidden = (scope: TableBarSlotScope | undefined) =>
  columnHidden(scope?.dynamicColumns ?? []);

type WithCheckboxInputs = Pick<TableBarHarness, "checkboxInputs">;

/** 面板各行勾选框的 value（即列 label，按面板行序） */
export const panelValues = (bar: WithCheckboxInputs) =>
  bar
    .checkboxInputs()
    .slice(1)
    .map(box => box.element.value);

/** 面板各行勾选框的选中态（按面板行序） */
export const panelChecked = (bar: WithCheckboxInputs) =>
  bar
    .checkboxInputs()
    .slice(1)
    .map(box => box.element.checked);

/* --------------------------------- 拖拽模拟 --------------------------------- */

const domOrder = (container: HTMLElement) =>
  Array.from(container.children).map(
    node => (node as HTMLElement).dataset.index
  );

/**
 * 模拟一次拖拽结束：sortablejs 已把第 oldIndex 个子节点挪到 newIndex，
 * 随后组件的 onEnd 收到该事件。`order()` 给出容器的子节点顺序，可知 DOM 位移是否被撤销。
 */
export function dragEnd(oldIndex: number, newIndex: number) {
  const onEnd = tableBarEnv().sortable.options.at(-1)?.onEnd;
  if (!onEnd) throw new Error("拖拽引擎尚未初始化");
  const container = document.createElement("div");
  const nodes = defaultColumns().map((column, index) => {
    const node = document.createElement("div");
    node.dataset.index = String(index);
    node.textContent = String(column.label);
    return node;
  });
  const moved = nodes.splice(oldIndex, 1)[0];
  nodes.splice(newIndex, 0, moved);
  nodes.forEach(node => container.appendChild(node));

  onEnd({ oldIndex, newIndex, evt: { item: moved } });
  return { container, order: () => domOrder(container) };
}

export { nextTick };
