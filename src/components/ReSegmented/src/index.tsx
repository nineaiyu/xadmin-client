import "./index.css";
import type { OptionsType } from "./type";
import { useResizeObserver } from "@vueuse/core";
import {
  defineComponent,
  getCurrentInstance,
  nextTick,
  type PropType,
  ref,
  watch
} from "vue";
import { renderSegmentedItems, renderSegmentedThumb } from "./rendItems";
import { useSegmentedSelection } from "./useSegmentedSelection";

const props = {
  options: {
    type: Array<OptionsType>,
    default: () => []
  },
  /**
   * 默认选中，按照第一个索引为 `0` 的模式，可选（`modelValue`只有传`number`类型时才为响应式）。
   * `Boolean` 是为 RePlusPage 表单布尔字段预留的兼容值：plus-pro-components 的
   * PlusRender 会把表单字段原始布尔值强制注入为 `modelValue`（调用侧无法覆盖），
   * 布尔值在本组件内不参与响应式，选中态回落到 `defaultValue` 驱动。
   */
  modelValue: {
    type: [String, Number, Boolean] as PropType<string | number | boolean>,
    require: false,
    default: "0"
  },
  defaultValue: {
    type: [String, Number, Boolean] as PropType<string | number | boolean>,
    require: false,
    default: "0"
  },
  /** 将宽度调整为父元素宽度   */
  block: {
    type: Boolean,
    default: false
  },
  /** 控件尺寸 */
  size: {
    type: String as PropType<"small" | "default" | "large">
  },
  /** 是否全局禁用，默认 `false` */
  disabled: {
    type: Boolean,
    default: false
  },
  /** 当内容发生变化时，设置 `resize` 可使其自适应容器位置 */
  resize: {
    type: Boolean,
    default: false
  }
};

export default defineComponent({
  name: "ReSegmented",
  props,
  emits: ["change", "update:modelValue"],
  setup(props, { emit }) {
    const rootRef = ref<HTMLElement>();
    /** 选中滑块的宽度与偏移（量到选中项后显示） */
    const width = ref(0);
    const translateX = ref(0);
    const initStatus = ref(false);
    const instance = getCurrentInstance()!;
    // 每个实例独立的 radio 组名：避免页面多个 ReSegmented 的选项互相串组
    const radioName = `pure-segmented-${instance.uid}`;

    const {
      curIndex,
      curMouseActive,
      segmentedItembg,
      handleChange,
      handleMouseenter,
      handleMouseleave
    } = useSegmentedSelection(props, {
      onUpdate: index => emit("update:modelValue", index),
      onChange: change => emit("change", change)
    });

    /** 量取选中项的宽度与偏移，滑块随之定位 */
    function handleInit(index = curIndex.value) {
      nextTick(() => {
        const curLabelRef = instance?.proxy?.$refs[`labelRef${index}`] as ElRef;
        if (!curLabelRef) return;
        width.value = curLabelRef.clientWidth;
        translateX.value = curLabelRef.offsetLeft;
        initStatus.value = true;
      });
    }

    // 观察自身容器（不再用文档级选择器，也不会在 size 变化时重复创建观察器）
    useResizeObserver(rootRef, () => {
      nextTick(() => handleInit(curIndex.value));
    });

    watch(
      () => curIndex.value,
      index => {
        nextTick(() => {
          handleInit(index);
        });
      },
      {
        immediate: true
      }
    );

    return () => (
      <div
        ref={rootRef}
        class={{
          "pure-segmented": true,
          "pure-segmented-block": props.block,
          "pure-segmented--large": props.size === "large",
          "pure-segmented--small": props.size === "small"
        }}
      >
        <div class="pure-segmented-group">
          {renderSegmentedThumb({
            width: width.value,
            translateX: translateX.value,
            visible: initStatus.value
          })}
          {renderSegmentedItems({
            options: props.options,
            radioName,
            disabled: props.disabled,
            selectedIndex: curIndex.value,
            hoveredIndex: curMouseActive.value,
            hoverBackground: segmentedItembg.value,
            onMouseenter: handleMouseenter,
            onMouseleave: handleMouseleave,
            onChange: handleChange
          })}
        </div>
      </div>
    );
  }
});
