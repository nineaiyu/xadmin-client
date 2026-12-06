import { ref } from "vue";
import { toggleRowExpansionAll, type ExpandableTableInstance } from "./utils";

export interface ToolbarTogglesOptions {
  /** 树形表格实例（props.tableRef 的读取器） */
  tableRef: () => ExpandableTableInstance | undefined;
  /** 初始展开态：仅在挂载时读取一次 */
  initialExpandAll: () => boolean | undefined;
  emitFullscreen: (fullscreen: boolean) => void;
}

/** 工具栏的两个轻量开关：树形行的展开 / 折叠，与表格全屏 */
export function useToolbarToggles(options: ToolbarTogglesOptions) {
  const isExpandAll = ref(options.initialExpandAll());
  const isFullscreen = ref(false);

  function onExpand() {
    isExpandAll.value = !isExpandAll.value;
    const tableRef = options.tableRef();
    const rows = tableRef?.data;
    if (rows) toggleRowExpansionAll(tableRef, rows, isExpandAll.value);
  }

  function onFullscreen() {
    isFullscreen.value = !isFullscreen.value;
    options.emitFullscreen(isFullscreen.value);
  }

  return { isExpandAll, isFullscreen, onExpand, onFullscreen };
}
