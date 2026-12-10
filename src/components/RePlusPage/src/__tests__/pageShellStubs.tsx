import { defineComponent, h, type PropType, type SetupContext } from "vue";

/**
 * 页面壳（RePlusPage index.vue）夹具的替身组件，经 pageShellMocks 顶替真实依赖。
 * 每个替身的根节点带 `data-stub="<角色>"`，并以 data-* 暴露收到的 props 与插槽
 * 作用域，供用例断言「页面壳把什么接给了谁」；事件由用例经 `vm.$emit` 触发。
 */

type Column = { label?: unknown; slot?: unknown };

const labelsOf = (columns: unknown) =>
  (Array.isArray(columns) ? columns : [])
    .map((column: Column) => String(column?.label ?? ""))
    .join("|");

const json = (value: unknown) => JSON.stringify(value ?? null);

/** 最近挂载的表格替身所暴露的底层接口 */
export const tableApiHolder: {
  current?: { getSelectionRows: () => unknown[]; clearSelection: () => void };
} = {};

/** 工具栏：title / buttons 两个具名插槽 + 默认插槽 */
export const StubTableBar = defineComponent({
  name: "PureTableBar",
  props: {
    columns: { type: Array, default: () => [] },
    refreshLoading: { type: Boolean, default: false },
    // pureTableBarProps 透传面里可观察的几项
    tableKey: { type: [String, Number], default: undefined },
    isExpandAll: { type: Boolean, default: undefined }
  },
  emits: ["refresh", "change", "fullscreen"],
  setup(props, { slots }: SetupContext) {
    return () =>
      h(
        "div",
        {
          "data-stub": "table-bar",
          "data-columns": labelsOf(props.columns),
          "data-refresh-loading": String(props.refreshLoading),
          "data-table-key": String(props.tableKey),
          "data-expand-all": String(props.isExpandAll)
        },
        [
          h("div", { "data-stub": "bar-title" }, slots.title?.() || []),
          h("div", { "data-stub": "bar-buttons" }, slots.buttons?.() || []),
          h(
            "div",
            { "data-stub": "bar-default" },
            slots.default?.({
              size: "bar-size",
              dynamicColumns: props.columns
            }) || []
          )
        ]
      );
  }
});

/**
 * 表格：操作列插槽以 operationProbe（经 pureTableProps 透传进来）指定的
 * { row, index } 调用；其余具名插槽（页面经页面壳转发的列插槽）逐个渲染并列出名字。
 */
export const StubPureTable = defineComponent({
  name: "PureTable",
  props: {
    columns: { type: Array, default: () => [] },
    data: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    pagination: {
      type: [Object, Boolean] as PropType<Record<string, unknown> | boolean>,
      default: undefined
    },
    size: { type: String, default: undefined },
    adaptive: { type: Boolean, default: false },
    alignWhole: { type: String, default: undefined },
    defaultExpandAll: { type: Boolean, default: false },
    rowKey: { type: String, default: undefined },
    tableLayout: { type: String, default: undefined },
    headerCellStyle: {
      type: [Object, Array, Function] as PropType<unknown>,
      default: undefined
    },
    rowClassName: {
      type: [Function, String] as PropType<unknown>,
      default: undefined
    },
    adaptiveConfig: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    treeProps: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    operationProbe: {
      type: Object as PropType<{ row?: unknown; index?: number }>,
      default: undefined
    }
  },
  emits: [
    "selection-change",
    "row-click",
    "page-size-change",
    "page-current-change",
    "sort-change"
  ],
  setup(props, { slots, expose }: SetupContext) {
    const api = { getSelectionRows: () => [], clearSelection: () => undefined };
    tableApiHolder.current = api;
    // 与真实 pure-table 一致：页面壳经 ref 拿到的是这份暴露面的代理
    expose({ getTableRef: () => api, setAdaptive: () => undefined });
    return () => {
      const probe = props.operationProbe ?? {
        row: props.data[0] ?? {},
        index: 0
      };
      const forwarded = Object.keys(slots).filter(
        name => name !== "default" && name !== "operation"
      );
      return h(
        "div",
        {
          "data-stub": "pure-table",
          "data-size": props.size ?? "",
          "data-loading": String(props.loading),
          "data-columns": labelsOf(props.columns),
          "data-row-count": String(props.data.length),
          "data-adaptive": String(props.adaptive),
          "data-align-whole": props.alignWhole ?? "",
          "data-expand-all": String(props.defaultExpandAll),
          "data-row-key": props.rowKey ?? "",
          "data-table-layout": props.tableLayout ?? "",
          "data-row-class-name": String(props.rowClassName),
          "data-header-cell-style": json(props.headerCellStyle),
          "data-adaptive-config": json(props.adaptiveConfig),
          "data-tree-props": json(props.treeProps),
          "data-slots": forwarded.join("|")
        },
        [
          h("div", { "data-stub": "table-pagination" }, json(props.pagination)),
          h(
            "div",
            { "data-stub": "table-operation" },
            slots.operation?.({ row: probe.row, index: probe.index }) || []
          ),
          ...forwarded.map(name =>
            h(
              "div",
              { "data-stub": `slot:${name}` },
              slots[name]?.({ row: { probe: name }, size: props.size }) || []
            )
          )
        ]
      );
    };
  }
});

/** 搜索区：v-model 与检索事件；plusSearchProps 透传落在根节点属性上 */
export const StubPlusSearch = defineComponent({
  name: "PlusSearch",
  props: {
    modelValue: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    columns: { type: Array, default: () => [] },
    colProps: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    defaultValues: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    rowProps: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    searchLoading: { type: Boolean, default: false },
    showNumber: { type: Number, default: undefined },
    needValidate: { type: Boolean, default: false },
    labelWidth: { type: String, default: undefined },
    labelPosition: { type: String, default: undefined }
  },
  emits: ["update:modelValue", "change", "reset", "search", "collapse"],
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "plus-search",
        "data-model": json(props.modelValue),
        "data-columns": labelsOf(props.columns),
        "data-col-props": json(props.colProps),
        "data-default-values": json(props.defaultValues),
        "data-row-props": json(props.rowProps),
        "data-loading": String(props.searchLoading),
        "data-show-number": String(props.showNumber),
        "data-need-validate": String(props.needValidate),
        "data-label-width": props.labelWidth ?? ""
      });
  }
});

/** 回收站抽屉：changed 直接联动列表刷新 */
export const StubRecycleBin = defineComponent({
  name: "ReRecycleBin",
  props: {
    api: { type: Object, default: undefined },
    localeName: { type: String, default: undefined },
    columns: { type: Array, default: () => [] },
    canRestore: { type: Boolean, default: false },
    canPurge: { type: Boolean, default: false }
  },
  emits: ["changed"],
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "recycle-bin",
        "data-has-api": String(Boolean(props.api)),
        "data-locale-name": props.localeName ?? "",
        "data-columns": labelsOf(props.columns),
        "data-can-restore": String(props.canRestore),
        "data-can-purge": String(props.canPurge)
      });
  }
});

/** 我的视图入口：套用时上抛条件 */
export const StubSavedViews = defineComponent({
  name: "SavedViews",
  props: {
    conditions: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    ready: { type: Boolean, default: false },
    columns: { type: Array, default: () => [] }
  },
  emits: ["apply"],
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "saved-views",
        "data-conditions": json(props.conditions),
        "data-ready": String(props.ready),
        "data-columns": labelsOf(props.columns)
      });
  }
});

/** 高级筛选入口：条件经 v-model 写回搜索条件对象，应用时上抛 */
export const StubAdvancedFilterEntry = defineComponent({
  name: "AdvancedFilterEntry",
  props: {
    modelValue: {
      type: Object as PropType<Record<string, unknown>>,
      default: undefined
    },
    columns: { type: Array, default: () => [] }
  },
  emits: ["update:modelValue", "applied"],
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "advanced-filter",
        "data-model": json(props.modelValue),
        "data-columns": labelsOf(props.columns)
      });
  }
});

/** 按钮组：工具栏与操作列各一个实例；透传的 OperationProps 落在 data-* 上 */
export const StubButtonOperation = defineComponent({
  name: "ButtonOperation",
  props: {
    row: { type: Object, default: undefined },
    size: { type: String, default: undefined },
    showNumber: { type: Number, default: undefined },
    buttons: { type: Array, default: () => [] },
    width: { type: Number, default: undefined },
    hideDetail: { type: Boolean, default: false }
  },
  emits: ["clickAction"],
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "button-operation",
        "data-row": json(props.row),
        "data-size": props.size ?? "",
        "data-show-number": String(props.showNumber),
        "data-codes": (props.buttons as Array<{ code?: unknown }>)
          .map(button => String(button?.code ?? ""))
          .join("|"),
        "data-width": String(props.width),
        "data-hide-detail": String(props.hideDetail)
      });
  }
});

/** 框架态（拒绝 / 错误）：自救入口经 retry / reset 上抛 */
export const StubPageState = defineComponent({
  name: "PageState",
  props: {
    state: { type: String, default: "ready" },
    errorDetail: {
      type: [String, Object] as PropType<unknown>,
      default: undefined
    },
    canReset: { type: Boolean, default: false }
  },
  emits: ["retry", "reset"],
  setup(props, { emit }) {
    return () =>
      h(
        "div",
        {
          "data-stub": "page-state",
          "data-state": props.state,
          "data-error-detail": String(props.errorDetail ?? ""),
          "data-can-reset": String(props.canReset)
        },
        [
          h(
            "button",
            {
              "data-stub": "page-state-retry",
              type: "button",
              onClick: () => emit("retry")
            },
            "重试"
          ),
          h(
            "button",
            {
              "data-stub": "page-state-reset",
              type: "button",
              onClick: () => emit("reset")
            },
            "重置筛选"
          )
        ]
      );
  }
});

/** 批量删除的二次确认：确认按钮触发 confirm */
export const ElPopconfirmStub = defineComponent({
  name: "ElPopconfirm",
  props: { title: { type: String, default: undefined } },
  emits: ["confirm"],
  setup(props, { slots, emit }: SetupContext) {
    return () => [
      h(
        "div",
        { "data-stub": "popconfirm-reference", "data-title": props.title },
        slots.reference?.() || []
      ),
      h(
        "button",
        {
          "data-stub": "popconfirm-confirm",
          type: "button",
          onClick: () => emit("confirm")
        },
        "确认"
      )
    ];
  }
});

/** 批量删除按钮上的图标 */
export const StubDeleteIcon = defineComponent({
  name: "StubDeleteIcon",
  setup() {
    return () => h("i", { "data-stub": "icon-delete" });
  }
});

/** 选择态条 / 批量删除容器的入场动画指令替身 */
export const motionFadeStub = {
  mounted: () => undefined
};
