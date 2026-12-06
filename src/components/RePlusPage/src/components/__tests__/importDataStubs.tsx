import {
  computed,
  defineComponent,
  h,
  inject,
  provide,
  ref,
  type DirectiveBinding,
  type ObjectDirective,
  type PropType,
  type Ref,
  type SetupContext,
  type VNode
} from "vue";

/**
 * 导入弹窗（ImportData.vue）夹具的替身组件，经 importDataMocks 顶替真实依赖。
 * 根节点带 `data-stub="<角色>"`，以 data-* 暴露收到的 props；插槽按真实组件的
 * 渲染约定调用（PlusForm 的 plus-field-* 具名插槽、表格列的行作用域）。
 */

type Row = Record<string, unknown>;

const json = (value: unknown) => JSON.stringify(value ?? null);

/** PlusForm 暴露的表单实例哨兵（组件 getRef 的返回值） */
export const FORM_INSTANCE = { name: "formInstance" };

/** 表单：渲染 v-model 的值与列定义摘要，逐个渲染 plus-field-* 插槽 */
export const StubPlusForm = defineComponent({
  name: "PlusForm",
  props: {
    modelValue: {
      type: Object as PropType<Row>,
      default: undefined
    },
    columns: { type: Array, default: () => [] },
    hasFooter: { type: Boolean, default: true },
    rowProps: { type: Object, default: undefined },
    labelPosition: { type: String, default: undefined },
    labelWidth: { type: String, default: undefined }
  },
  emits: ["update:modelValue"],
  setup(props, { slots, expose }: SetupContext) {
    expose({ formInstance: FORM_INSTANCE });
    return () => {
      const fields = Object.keys(slots)
        .filter(name => name.startsWith("plus-field-"))
        .map(name => name.slice("plus-field-".length));
      return h(
        "form",
        {
          "data-stub": "plus-form",
          "data-has-footer": String(props.hasFooter),
          "data-row-props": json(props.rowProps),
          "data-label-position": props.labelPosition ?? "",
          "data-label-width": props.labelWidth ?? "",
          "data-fields": fields.join("|")
        },
        fields.map(field =>
          h(
            "div",
            { "data-stub": `field:${field}` },
            slots[`plus-field-${field}`]?.() || []
          )
        )
      );
    };
  }
});

/** 上传：file-list 经 v-model 双向绑定 */
export const StubUpload = defineComponent({
  name: "ElUpload",
  props: {
    fileList: { type: Array as PropType<Row[]>, default: () => [] },
    autoUpload: { type: Boolean, default: true },
    accept: { type: String, default: undefined },
    action: { type: String, default: undefined },
    drag: { type: Boolean, default: false }
  },
  emits: ["update:fileList"],
  setup(props, { slots }: SetupContext) {
    return () =>
      h(
        "div",
        {
          "data-stub": "upload",
          "data-accept": props.accept ?? "",
          "data-auto-upload": String(props.autoUpload),
          "data-action": props.action ?? "",
          "data-drag": String(props.drag),
          "data-file-count": String(props.fileList.length)
        },
        slots.default?.() || []
      );
  }
});

/** 下拉：值与占位文案；选项由默认插槽提供 */
export const StubSelect = defineComponent({
  name: "ElSelect",
  props: {
    modelValue: {
      type: [String, Number] as PropType<string | number>,
      default: undefined
    },
    placeholder: { type: String, default: undefined },
    clearable: { type: Boolean, default: false },
    filterable: { type: Boolean, default: false }
  },
  emits: ["update:modelValue", "change"],
  setup(props, { slots }: SetupContext) {
    return () =>
      h(
        "div",
        {
          "data-stub": "select",
          "data-value": String(props.modelValue ?? ""),
          "data-placeholder": props.placeholder ?? ""
        },
        slots.default?.() || []
      );
  }
});

export const StubOption = defineComponent({
  name: "ElOption",
  props: {
    label: { type: [String, Number] as PropType<string | number>, default: "" },
    value: { type: [String, Number] as PropType<string | number>, default: "" }
  },
  setup(props) {
    return () =>
      h("div", {
        "data-stub": "option",
        "data-label": String(props.label),
        "data-value": String(props.value)
      });
  }
});

/** 单行输入：原生 input，输入即上抛 */
export const StubInput = defineComponent({
  name: "ElInput",
  props: {
    modelValue: { type: String, default: "" },
    placeholder: { type: String, default: undefined },
    maxlength: { type: [String, Number], default: undefined }
  },
  emits: ["update:modelValue"],
  setup(props, { emit }) {
    return () =>
      h("input", {
        "data-stub": "input",
        "data-placeholder": props.placeholder ?? "",
        "data-maxlength": String(props.maxlength ?? ""),
        value: props.modelValue,
        onInput: (event: Event) =>
          emit("update:modelValue", (event.target as HTMLInputElement).value)
      });
  }
});

/** 气泡提示：只渲染默认插槽 */
export const StubTooltip = defineComponent({
  name: "ElTooltip",
  props: { content: { type: String, default: undefined } },
  setup(props, { slots }: SetupContext) {
    return () =>
      h(
        "div",
        { "data-stub": "tooltip", "data-content": props.content ?? "" },
        slots.default?.() || []
      );
  }
});

const TABLE_ROWS = Symbol("tableRows");

/**
 * 表格：把行数据供给内部表格列；表格列对每行渲染一个作用域为 { row, $index }
 * 的单元格（声明了 prop 的列另渲染该字段的文本）
 */
export const StubTable = defineComponent({
  name: "ElTable",
  props: {
    data: { type: Array as PropType<Row[]>, default: () => [] },
    border: { type: Boolean, default: false },
    maxHeight: { type: [String, Number], default: undefined },
    size: { type: String, default: undefined }
  },
  setup(props, { slots }: SetupContext) {
    provide(
      TABLE_ROWS,
      computed(() => props.data)
    );
    return () =>
      h(
        "div",
        {
          "data-stub": "table",
          "data-row-count": String(props.data.length),
          "data-border": String(props.border),
          "data-max-height": String(props.maxHeight ?? ""),
          "data-size": props.size ?? ""
        },
        slots.default?.() || []
      );
  }
});

export const StubTableColumn = defineComponent({
  name: "ElTableColumn",
  props: {
    label: { type: String, default: undefined },
    prop: { type: String, default: undefined },
    width: { type: [String, Number], default: undefined },
    showOverflowTooltip: { type: Boolean, default: false }
  },
  setup(props, { slots }: SetupContext) {
    const rows = inject<Ref<Row[]>>(TABLE_ROWS, ref<Row[]>([]));
    return () => {
      const cells: VNode[] = [];
      const prop = props.prop;
      if (prop) {
        cells.push(
          ...rows.value.map((row, index) =>
            h(
              "span",
              { "data-stub": "cell", "data-index": String(index) },
              String(row[prop] ?? "")
            )
          )
        );
      }
      if (slots.default) {
        cells.push(
          ...rows.value.map((row, index) =>
            h(
              "div",
              { "data-stub": "cell", "data-index": String(index) },
              slots.default?.({ row, $index: index }) || []
            )
          )
        );
      }
      return h(
        "div",
        {
          "data-stub": "table-column",
          "data-label": props.label ?? "",
          "data-prop": props.prop ?? "",
          "data-width": String(props.width ?? ""),
          "data-overflow-tooltip": String(props.showOverflowTooltip)
        },
        cells
      );
    };
  }
});

/** 上传区图标 */
export const StubUploadIcon = defineComponent({
  name: "StubUploadIcon",
  setup() {
    return () => h("i", { "data-stub": "icon-upload" });
  }
});

/** 全局注册的离线图标：以图标参数是否为上传图标标识自身 */
export const StubIconify = defineComponent({
  name: "IconifyIconOffline",
  props: {
    icon: {
      type: [Object, Function] as PropType<unknown>,
      default: undefined
    },
    width: { type: [String, Number], default: undefined }
  },
  setup(props) {
    return () =>
      h("i", {
        "data-stub": "iconify",
        "data-width": String(props.width ?? "")
      });
  }
});

type LoadingBinding = DirectiveBinding<boolean>;

/** v-loading 指令替身：把绑定值写到元素的 data-loading 上 */
export const loadingDirective: ObjectDirective<HTMLElement, boolean> = {
  mounted(element: HTMLElement, binding: LoadingBinding) {
    element.dataset.loading = String(binding.value);
  },
  updated(element: HTMLElement, binding: LoadingBinding) {
    element.dataset.loading = String(binding.value);
  }
};
