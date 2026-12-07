import { onBeforeUnmount, ref } from "vue";
import { isPastThreshold, pointerPercent } from "./geometry";
import type { ContextProps } from "./index.tsx";

/** 拖拽期间给 body 加类：CSS 全局禁选，覆盖鼠标移出容器后继续划选的缝隙 */
const DRAGGING_BODY_CLASS = "splitter-dragging";

/** 组件当前的分栏参数（按下 / 移动时按需读取） */
export interface SplitDragSource {
  split: () => ContextProps["split"];
  minPercent: () => number;
}

/** 拖拽过程中向组件回报的三类结果 */
export interface SplitDragEvents {
  /** 拖拽中每次比例更新 */
  onPercent: (value: number) => void;
  /** 拖拽结束（位移已超阈值） */
  onDragEnd: () => void;
  /** 未拖动且起点在中央按钮上：视为点击重置 */
  onClickReset: () => void;
}

/**
 * 分隔条的指针拖拽状态机。按下即点亮 pressed（防划选遮罩 + 选区锁），位移超阈值
 * 才进入 dragging（拖拽光标 + 比例更新）。两者必须解耦——若等超阈值才点亮，按下到
 * 点亮之间存在窗口期，浏览器已按原生语义开始划选右侧内容（用户感知为"拖分隔条却在
 * 选右栏文本"），且高亮在松手后残留。
 */
export function useSplitDrag(source: SplitDragSource, events: SplitDragEvents) {
  const pressed = ref(false);
  const dragging = ref(false);
  /** 等待位移判定是「点击」还是「拖拽」 */
  let armed = false;
  /** 本次按下的起点是否落在中央重置按钮上（未拖动时 = 点击重置） */
  let fromButton = false;
  let downX = 0;
  let downY = 0;

  /** 拖拽期间锁定全局选区 */
  const lockSelection = (locked: boolean) =>
    document.body.classList.toggle(DRAGGING_BODY_CLASS, locked);

  /**
   * 结束本次按下：位移已超阈值 → 拖拽结束（触发 drag-end 保存）；
   * 未拖动且起点在中央按钮上 → 视为点击按钮，恢复默认比例。
   */
  const finishPointer = (): void => {
    if (!armed) return;
    armed = false;
    const moved = dragging.value;
    dragging.value = false;
    pressed.value = false;
    lockSelection(false);
    if (moved) {
      events.onDragEnd();
    } else if (fromButton) {
      events.onClickReset();
    }
    fromButton = false;
  };

  const onResizerMouseDown = (e: MouseEvent): void => {
    if (e.button !== 0) return;
    armed = true;
    dragging.value = false;
    pressed.value = true;
    lockSelection(true);
    // 按钮区域同样可作拖拽起点（分隔条中央最顺手），是否「点击重置」
    // 留到 mouseup 用位移阈值判定
    fromButton = !!(e.target as HTMLElement).closest(".splitter-reset-btn");
    downX = e.pageX;
    downY = e.pageY;
    // mouseup 兜底挂 window：拖拽中鼠标移出容器边界后 mask 不再覆盖，
    // 容器收不到 mouseup，若只监听容器会在"外部松手"场景丢失 drag-end
    // （percent 已实时变化但配置永不落盘）。once 自动清理，无需手动解绑。
    window.addEventListener("mouseup", finishPointer, { once: true });
  };

  const onMouseMove = (e: MouseEvent): void => {
    // 极端兜底：alt-tab 等场景 window mouseup 不派发，鼠标回到容器内
    // 一旦探测到按键已松开则按拖拽结束处理（补发 drag-end 保存配置）
    if (e.buttons === 0) {
      if (armed) {
        finishPointer();
      }
      return;
    }
    if (!armed) return;

    // 位移阈值：按下与抬起之间的同点位微小 mousemove（真实点击几乎必有）
    // 不算拖拽——既避免点击重置按钮被误判为拖拽，也不产生无意义的宽度闪变
    if (!dragging.value && !isPastThreshold(e.pageX, e.pageY, downX, downY)) {
      return;
    }
    dragging.value = true;

    const vertical = source.split() === "vertical";
    const percent = pointerPercent(
      e.currentTarget as HTMLElement,
      vertical ? e.pageX : e.pageY,
      vertical,
      source.minPercent()
    );
    if (percent !== null) {
      events.onPercent(percent);
    }
  };

  // 组件在按下/拖拽途中被卸载（如切换路由）时兜底解锁选区
  onBeforeUnmount(() => lockSelection(false));

  return { pressed, dragging, onResizerMouseDown, onMouseMove };
}
