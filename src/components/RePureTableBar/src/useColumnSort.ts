import { nextTick, type Ref } from "vue";
import { useSortable, type SortableDragPayload } from "@/hooks/useSortable";
import type { TableColumnLike } from "./utils";

/** 拖拽结束处理真正依赖的事件面：起止下标与被拖节点 */
type DragEndLike = {
  oldIndex?: number;
  newIndex?: number;
  evt: Pick<SortableDragPayload["evt"], "item">;
};

/**
 * 按一次拖拽的结果处理列序：起止任一端是固定列则拒绝，并撤销 sortablejs
 * 已完成的 DOM 位移；否则按目标下标重排并持久化。
 *
 * 纯函数形态，`dynamicColumns` 与 `persist` 由调用方注入。
 */
export function applyColumnDrag(
  dynamicColumns: Ref<TableColumnLike[]>,
  { oldIndex, newIndex, evt }: DragEndLike,
  persist: () => void
): boolean {
  if (newIndex === undefined || oldIndex === undefined) return false;
  const targetThElem = evt.item;
  const wrapperElem = targetThElem.parentNode as HTMLElement;
  const oldColumn = dynamicColumns.value[oldIndex];
  const newColumn = dynamicColumns.value[newIndex];
  if (oldColumn?.fixed || newColumn?.fixed) {
    // 当前列存在 fixed 属性则不可拖拽：撤销 DOM 位移
    const oldThElem = wrapperElem.children[oldIndex] as HTMLElement;
    if (newIndex > oldIndex) {
      wrapperElem.insertBefore(targetThElem, oldThElem);
    } else {
      wrapperElem.insertBefore(
        targetThElem,
        oldThElem ? oldThElem.nextElementSibling : oldThElem
      );
    }
    return false;
  }
  const currentRow = dynamicColumns.value.splice(oldIndex, 1)[0];
  dynamicColumns.value.splice(newIndex, 0, currentRow);
  persist();
  return true;
}

/** 勾选组组件实例 → 拖拽容器（其首个子元素即列清单） */
function toSortContainer(instance: unknown): HTMLElement | undefined {
  const element = (instance as { $el?: HTMLElement } | null)?.$el;
  return element?.firstElementChild as HTMLElement | undefined;
}

export interface ColumnSortOptions {
  dynamicColumns: Ref<TableColumnLike[]>;
  persistPrefs: () => void;
}

/**
 * 列展示拖拽排序（手势由 useSortable 承载，sortablejs 按需加载）。
 *
 * 复用同一实例：rowDrop 会在每次触发拖拽按钮时重整（先销毁再挂载），
 * 重复 create 会在同一 wrapper 上叠加监听。触屏降级：原先仅 mouseenter
 * 触发（触屏无 hover，列排序不可用），现由 mousedown / touchstart 同样触发
 * （Sortable 自身支持 touch 拖拽）。
 */
export function useColumnSort(options: ColumnSortOptions) {
  // 非响应式持有：容器只在拖拽手柄交互时才初始化，不随弹层内容出现自动挂载
  let container: HTMLElement | undefined;
  const registerGroup = (instance: unknown) => {
    container = toSortContainer(instance);
  };

  const { init: initColumnSort, destroy: destroyColumnSort } = useSortable(
    () => container,
    {
      animation: 300,
      handle: ".drag-btn",
      onEnd: payload => {
        applyColumnDrag(options.dynamicColumns, payload, options.persistPrefs);
      }
    }
  );

  const rowDrop = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    nextTick(async () => {
      destroyColumnSort();
      await initColumnSort();
    });
  };

  return { registerGroup, rowDrop };
}
