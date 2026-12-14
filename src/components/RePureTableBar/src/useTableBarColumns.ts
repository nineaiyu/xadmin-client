import { computed, ref, watch } from "vue";
import { cloneDeep, getKeyList, isBoolean, isFunction } from "@pureadmin/utils";
import { createColumnSettings } from "./columnSettings";
import { resolveColumnCheckState, type TableColumnLike } from "./utils";
import type { useTablePrefs } from "./useTablePrefs";
import type { ColumnSettingsController, TableBarChangePayload } from "./types";

export interface TableBarColumnsOptions {
  /** 当前列元数据（props.columns 的读取器；就地增删可被侦测） */
  columns: () => TableColumnList;
  tablePrefs: ReturnType<typeof useTablePrefs>;
  /** 容器类名读取器（随全屏状态变化） */
  renderClass: () => string;
  /** 是否带表格（默认插槽） */
  hasDefaultSlot: () => boolean;
  emitChange: (payload: TableBarChangePayload) => void;
}

/**
 * 表格工具栏的列状态与偏好：列显隐 / 顺序 / 密度的持有者，
 * 也是「持久化只经 persistPrefs 一处收口」的落点。
 */
export function useTableBarColumns(options: TableBarColumnsOptions) {
  const { tablePrefs } = options;
  const size = ref(tablePrefs.size.value);
  const checkAll = ref(true);
  const isIndeterminate = ref(false);
  const filterColumns = computed(() => {
    return cloneDeep(options.columns()).filter((column: TableColumnLike) =>
      isBoolean(column?.hide)
        ? !column.hide
        : !(isFunction(column?.hide) && column?.hide())
    );
  });
  const checkedColumns = ref(
    getKeyList(cloneDeep(filterColumns.value ?? []), "label")
  );
  const checkColumnList = ref(
    getKeyList(cloneDeep(options.columns() ?? []), "label")
  );
  const dynamicColumns = ref(cloneDeep(options.columns()));

  /** 列状态持久化（本地即写 + 远端防抖）：只在用户交互路径调用 */
  const persistPrefs = () => {
    tablePrefs.save(dynamicColumns.value, size.value);
  };

  const handlers = createColumnSettings({
    dynamicColumns,
    checkedColumns,
    checkAll,
    isIndeterminate,
    checkColumnList,
    persistPrefs
  });

  function onReset(persist = false) {
    dynamicColumns.value = cloneDeep(options.columns());
    tablePrefs.apply(dynamicColumns.value);
    checkColumnList.value = getKeyList(
      cloneDeep(options.columns() ?? []),
      "label"
    );
    // 勾选态跟随「应用偏好后」的列：偏好隐藏的列不得显示为已勾选
    const state = resolveColumnCheckState(dynamicColumns.value);
    checkedColumns.value = state.checked;
    checkAll.value = state.all;
    isIndeterminate.value = state.indeterminate;
    if (persist) persistPrefs();
  }

  /** 用户显式重置：清空持久化偏好（含密度）后按默认列重建——先重建会把已存偏好重新套回 */
  function resetToDefault() {
    tablePrefs.reset();
    size.value = tablePrefs.size.value;
    onReset(false);
  }

  const handleChange = () => {
    options.emitChange({
      dynamicColumns: dynamicColumns.value,
      size: size.value,
      renderClass: options.hasDefaultSlot() ? "" : options.renderClass()
    });
  };

  // 列变化侦测绑定的是挂载时传入的那个数组：就地增删可被观察到，
  // 整体替换为新数组不触发（读取器只在此求值一次）
  watch(options.columns(), () => onReset(), { deep: true });

  // 首帧即应用偏好（放在 change watcher 之前，父组件先拿到带偏好的列）
  onReset();

  watch(() => [dynamicColumns.value, options.renderClass()], handleChange, {
    deep: true,
    immediate: true
  });

  /** 密度切换：写 size、同步父组件并持久化 */
  function setSize(next: string) {
    size.value = next;
    handleChange();
    persistPrefs();
  }

  const settings: ColumnSettingsController = {
    ...handlers,
    checkAll,
    isIndeterminate,
    checkedColumns,
    checkColumnList,
    dynamicColumns,
    persistPrefs,
    onReset,
    resetToDefault
  };

  return { size, dynamicColumns, setSize, settings };
}
