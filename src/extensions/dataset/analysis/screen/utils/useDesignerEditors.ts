import { computed, ref, type ComputedRef, type Ref } from "vue";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import type {
  DashboardItem,
  DatasetItem
} from "@/extensions/dataset/api/dataset/datasets";
import type FreeCanvasBoard from "../components/FreeCanvasBoard.vue";
import { createFreeEditor } from "./createFreeEditor";
import { createGridEditor, type GridBoardHandle } from "./createGridEditor";
import { usePaneHistory } from "./history";
import type { TranslateFn } from "./types";

/**
 * 设计器的两个编辑域、撤销栈与派生态（自 designer.vue 抽出，行数门禁）。
 *
 * 两种画布模式各有独立的编辑域工厂（几何与批量语义都在工厂里）：栅格是 12 列栅格 +
 * 步进拖拽 + 重叠驳回 + 单选；自由是像素坐标 + 手势 + 组拖动 + 对齐分布 + 剪贴板 +
 * 模板 + 显示缩放 + 多选。撤销栈按模式各持一个（模式切换不把另一份载荷混进历史），
 * 对外按当前模式分派。
 *
 * 编辑域与撤销栈互为构造依赖（栈依赖窗格引用，域需要 pushHistory 入口）：
 * `pushActive` 先占位、栈建好后接上，解析时序与原先在组件内声明时一致。
 */
export function useDesignerEditors(deps: {
  t: TranslateFn;
  markDirty: () => void;
  isFree: ComputedRef<boolean>;
  dashboards: Ref<DashboardItem[]>;
  datasets: Ref<DatasetItem[]>;
}) {
  const gridBoardRef = ref<GridBoardHandle>(null);
  const freeBoardRef = ref<InstanceType<typeof FreeCanvasBoard> | null>(null);

  let pushActive: (key?: string) => void = () => undefined;

  const grid = createGridEditor({
    t: deps.t,
    markDirty: deps.markDirty,
    pushHistory: key => pushActive(key),
    board: gridBoardRef
  });

  const free = createFreeEditor({
    t: deps.t,
    markDirty: deps.markDirty,
    pushHistory: key => pushActive(key),
    dashboards: deps.dashboards,
    datasets: deps.datasets,
    viewport: computed(() => freeBoardRef.value?.viewportEl)
  });

  const gridHistory = usePaneHistory({
    panes: grid.panes,
    selectedPk: grid.selectedPk,
    markDirty: deps.markDirty
  });
  const freeHistory = usePaneHistory({
    panes: free.panes,
    design: free.design,
    selection: free.selection,
    markDirty: deps.markDirty
  });

  const history = computed(() =>
    deps.isFree.value ? freeHistory : gridHistory
  );
  const pushHistory = (key?: string) => history.value.pushHistory(key);
  pushActive = pushHistory;

  const canUndo = computed(() => history.value.canUndo.value);
  const canRedo = computed(() => history.value.canRedo.value);
  const undo = () => history.value.undo();
  const redo = () => history.value.redo();

  /** 当前模式的窗格清单（清空 / 提示按它工作） */
  const activePanes = computed(() =>
    deps.isFree.value ? free.panes.value : grid.panes.value
  );
  /** 属性面板目标：自由多选时切「多选面板」，其余按各模式单选目标 */
  const inspectorPane = computed(() =>
    deps.isFree.value ? free.singleSelected.value : grid.selected.value
  );
  /** 多选面板的批量属性按选中的窗格算公共值与适用性（顺序 = 数据顺序） */
  const freeSelectedPanes = computed(() =>
    free.panes.value.filter(pane => free.selection.value.includes(pane.pk))
  );
  /** 快捷键的目标窗格（自由取主选，栅格取单选） */
  const selectedPane = computed<ScreenLayoutPane | undefined>(() =>
    deps.isFree.value ? free.primaryPane.value : grid.selected.value
  );

  return {
    gridBoardRef,
    freeBoardRef,
    grid,
    free,
    history,
    gridHistory,
    freeHistory,
    pushHistory,
    canUndo,
    canRedo,
    undo,
    redo,
    activePanes,
    inspectorPane,
    freeSelectedPanes,
    selectedPane
  };
}
