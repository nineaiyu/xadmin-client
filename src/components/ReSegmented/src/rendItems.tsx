import { h, type VNode } from "vue";
import { isFunction } from "@pureadmin/utils";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { Z_INDEX } from "@/utils/zIndex";
import type { OptionsType } from "./type";
import type { SegmentChange } from "./useSegmentedSelection";

/** 选项渲染过程中向组件回报的事件 */
export interface SegmentItemEvents {
  onMouseenter: (change: SegmentChange, event: Event) => void;
  onMouseleave: (event: Event) => void;
  onChange: (change: SegmentChange) => void;
}

/** 渲染全部选项所需的当前状态 */
export interface SegmentItemsContext extends SegmentItemEvents {
  options: OptionsType[];
  /** 本实例的 radio 组名（避免页面多个实例的选项互相串组） */
  radioName: string;
  disabled: boolean;
  /** 当前选中下标 */
  selectedIndex: string | number | boolean;
  /** 正被悬停的选项下标（-1 = 无） */
  hoveredIndex: number;
  /** 悬停时的浮起底色（空串 = 不浮起） */
  hoverBackground: string;
}

/** 选中滑块的定位 */
export interface SegmentThumb {
  width: number;
  translateX: number;
  /** 是否已量到选中项（量到之前隐藏） */
  visible: boolean;
}

/** 单个选项：原生 radio（键盘 / 读屏语义）+ 图标与文案 */
function renderSegmentedItem(
  option: OptionsType,
  index: number,
  ctx: SegmentItemsContext
): VNode {
  const { radioName, disabled } = ctx;
  const selected = ctx.selectedIndex === index;
  const hovered = ctx.hoveredIndex === index;
  return (
    <label
      ref={`labelRef${index}`}
      class={[
        "pure-segmented-item",
        (disabled || option?.disabled) && "pure-segmented-item-disabled"
      ]}
      style={{
        background: hovered ? ctx.hoverBackground : "",
        color: disabled
          ? undefined
          : !option.disabled && (selected || hovered)
            ? "hsl(var(--fg) / 88%)"
            : ""
      }}
      onMouseenter={event => ctx.onMouseenter({ option, index }, event)}
      onMouseleave={event => ctx.onMouseleave(event)}
    >
      {/* 键盘/读屏可用：native radio 携带组名、选中态与禁用态，
          由 change 事件统一处理（点击 label 会由浏览器转发到本 input） */}
      <input
        type="radio"
        name={radioName}
        value={String(index)}
        checked={selected}
        disabled={disabled || !!option?.disabled}
        aria-label={typeof option.label === "string" ? option.label : undefined}
        onChange={() => ctx.onChange({ option, index })}
      />
      <div
        class="pure-segmented-item-label"
        v-tippy={{
          content: option?.tip,
          zIndex: Z_INDEX.tippy
        }}
      >
        {option.icon && !isFunction(option.label) ? (
          <span
            class="pure-segmented-item-icon"
            style={{ marginRight: option.label ? "6px" : 0 }}
          >
            {h(
              useRenderIcon(option.icon, {
                ...option?.iconAttrs
              })
            )}
          </span>
        ) : null}
        {option.label ? (
          isFunction(option.label) ? (
            h(option.label)
          ) : (
            <span>{option.label}</span>
          )
        ) : null}
      </div>
    </label>
  );
}

/** 全部选项（下标即 radio 的取值） */
export function renderSegmentedItems(ctx: SegmentItemsContext): VNode[] {
  return ctx.options.map((option, index) =>
    renderSegmentedItem(option, index, ctx)
  );
}

/** 选中滑块：按量到的宽度与偏移定位 */
export function renderSegmentedThumb(thumb: SegmentThumb): VNode {
  return (
    <div
      class="pure-segmented-item-selected"
      style={{
        width: `${thumb.width}px`,
        transform: `translateX(${thumb.translateX}px)`,
        display: thumb.visible ? "block" : "none"
      }}
    />
  );
}
