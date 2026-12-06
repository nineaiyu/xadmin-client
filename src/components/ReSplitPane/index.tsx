import "./index.css";
import resizer from "./resizer";
import { computed, type PropType, defineComponent } from "vue";
import { resolveKeyboardPercent } from "./keyboard";
import { useSplitDrag } from "./useSplitDrag";

export interface ContextProps {
  /** 双侧最小百分比边界（左栏不得小于 minPercent，右栏同理） */
  minPercent: number;
  /** 重置按钮/双击分隔条恢复到的默认百分比 */
  defaultPercent: number;
  /** vertical = 左右分栏，horizontal = 上下分栏 */
  split: "vertical" | "horizontal";
}

/**
 * 可拖拽分栏容器（移植自 vue-pure-admin ReSplitPane，增强点）：
 * - 受控模式：宽度比例由 v-model:percent 外部持有（便于持久化），拖拽中实时
 *   emit("update:percent")，拖拽结束 emit("drag-end") 供外部保存；
 * - 重置：双击分隔条或点击分隔条上的悬浮按钮，恢复 defaultPercent；
 * - 修正原版 onMousemove 依赖全局 event 的问题；拖拽期容器覆盖透明 mask
 *   防止划选文本。
 */
export default defineComponent({
  name: "ReSplitPane",
  components: { resizer },
  props: {
    splitSet: {
      type: Object as PropType<ContextProps>,
      required: true
    },
    /** 左栏（或上栏）宽度百分比，受控值 */
    percent: {
      type: Number,
      required: true
    }
  },
  emits: ["update:percent", "resize", "drag-end", "reset"],
  setup(props, ctx) {
    /** 左栏（或上栏）的尺寸属性：左右分栏控宽，上下分栏控高 */
    const sizeProp = props.splitSet.split === "vertical" ? "width" : "height";

    /** 比例更新：受控回写 + resize 通知 */
    const applyPercent = (value: number) => {
      ctx.emit("update:percent", value);
      ctx.emit("resize", value);
    };

    /** 恢复默认比例：额外发 reset，并按一次拖拽结束通知外部保存 */
    const resetPercent = () => {
      applyPercent(props.splitSet.defaultPercent);
      ctx.emit("reset", props.splitSet.defaultPercent);
      ctx.emit("drag-end", props.splitSet.defaultPercent);
    };

    /** 键盘调比例：方向键 ±1%（Shift ±5%），Home/End 到最小/最大允许位，Enter/Space 重置 */
    const onResizerKeydown = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        resetPercent();
        return;
      }
      const next = resolveKeyboardPercent(
        e,
        props.percent,
        props.splitSet.split,
        props.splitSet.minPercent
      );
      if (next === null) return;
      e.preventDefault();
      applyPercent(next);
      ctx.emit("drag-end", next);
    };

    const drag = useSplitDrag(
      {
        split: () => props.splitSet.split,
        minPercent: () => props.splitSet.minPercent
      },
      {
        onPercent: applyPercent,
        onDragEnd: () => ctx.emit("drag-end", props.percent),
        onClickReset: resetPercent
      }
    );

    /** 拖拽光标跟随分栏方向；仅按下（未确认拖拽）时保持默认光标 */
    const cursor = computed(() => {
      return drag.dragging.value
        ? props.splitSet.split === "vertical"
          ? { cursor: "col-resize" }
          : { cursor: "row-resize" }
        : { cursor: "default" };
    });

    return () => (
      <div
        class="vue-splitter-container clearfix"
        style={cursor.value}
        onMousemove={(e: MouseEvent) => drag.onMouseMove(e)}
      >
        <div
          class={`splitter-pane splitter-paneL ${props.splitSet.split}`}
          style={{ [sizeProp]: `${props.percent}%` }}
        >
          {ctx.slots.paneL?.()}
        </div>
        <resizer
          split={props.splitSet.split}
          percent={props.percent}
          onNudge={onResizerKeydown}
          onMousedown={(e: MouseEvent) => drag.onResizerMouseDown(e)}
          onDblclick={() => resetPercent()}
        ></resizer>
        <div class={`splitter-pane splitter-paneR ${props.splitSet.split}`}>
          {ctx.slots.paneR?.()}
        </div>
        <div
          v-show={drag.pressed.value}
          class="vue-splitter-container-mask"
        ></div>
      </div>
    );
  }
});
