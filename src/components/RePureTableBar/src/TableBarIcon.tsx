import {
  defineComponent,
  h,
  resolveDirective,
  withDirectives,
  type Component,
  type PropType
} from "vue";
import {
  ICON_CLASS,
  iconKeydown,
  rendTippyProps,
  triggerKeydown
} from "./utils";

/**
 * 表格工具栏的图标按钮：统一可访问名、可聚焦与键盘激活。
 *
 * 尺寸只由 table-bar-action 承担：再挂 w-4 会在级联里压过 28px 热区宽，
 * border-box 下 glyph 内容盒被挤到 4px（图标肉眼不可见，见 utility 注释）。
 */
export default defineComponent({
  name: "TableBarIcon",
  props: {
    icon: {
      type: [Object, Function] as PropType<Component>,
      required: true
    },
    /** 可访问名，同时作为悬浮提示 */
    label: { type: String, required: true },
    /** 旋转动画（刷新进行中） */
    spin: { type: Boolean, default: false },
    style: {
      type: Object as PropType<Record<string, string>>,
      default: undefined
    },
    /**
     * 作为弹层 / 下拉的触发器：不响应 click，键盘激活时派发 click 交给
     * EP 的触发器（tooltip / dropdown 自己监听 click 开合）。
     */
    trigger: { type: Boolean, default: false }
  },
  emits: ["click"],
  setup(props, { emit }) {
    return () => {
      const vnode = h(props.icon, {
        class: [
          "table-bar-action",
          ...ICON_CLASS,
          ...(props.spin ? ["animate-spin"] : [])
        ],
        style: props.style,
        // a11y：图标按钮需可访问名；显式 aria-hidden=false 保证名称生效
        "aria-label": props.label,
        "aria-hidden": false,
        role: "button",
        tabindex: 0,
        onClick: props.trigger ? undefined : () => emit("click"),
        onKeydown: props.trigger
          ? triggerKeydown
          : iconKeydown(() => emit("click"))
      });
      // 图标以运行期值传入（非静态标签），指令须显式挂到它的根节点上
      const tippy = resolveDirective("tippy");
      return tippy
        ? withDirectives(vnode, [[tippy, rendTippyProps(props.label)]])
        : vnode;
    };
  }
});
