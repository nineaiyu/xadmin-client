import { nextTick, type Ref } from "vue";
import type { DetailResult } from "@/api/types";
import { selectedPks, type SelectionRow } from "./selection";

/** 内嵌列表的选择 API（表格实例暴露的两个方法） */
type TableSelection = {
  toggleRowSelection: (row: SelectionRow, selected?: boolean) => void;
  clearSelection: () => void;
};

/** 勾选同步读取的当前状态 */
export interface SelectionSyncSource {
  /** 内嵌列表当前的行数据 */
  dataList: Ref<SelectionRow[]>;
  /** v-model 当前已选集合 */
  selectValue: Ref;
  /** 已选集合的主键字段 */
  valueKey: () => string;
  /** 是否多选形态（单选不回显勾选） */
  multiple: () => boolean;
}

/**
 * 内嵌列表的勾选同步：取数完成后记下当前页行数据并把已选中的行回显为勾选，
 * 移除标签时取消对应行的勾选，清除时清空列表勾选并把 v-model 复位。
 * 行数据与已选集合由宿主持有，本 hook 只经列表实例的公开方法驱动勾选。
 */
export function useTableSelectionSync(
  tableRef: Ref,
  source: SelectionSyncSource
) {
  // RePlusPage → 表格实例：两级实例引用
  const table = () =>
    tableRef.value.getTableRef().getTableRef() as TableSelection;

  const searchComplete = ({ res: { data } }: { res: DetailResult }) => {
    source.dataList.value = data?.results ?? [];
    nextTick(() => {
      const { toggleRowSelection } = table();
      if (source.multiple()) {
        const selectPks = selectedPks(
          source.selectValue.value,
          source.valueKey()
        );
        source.dataList.value.forEach(item => {
          if (selectPks.indexOf(item.pk) > -1) {
            toggleRowSelection(item, true);
          }
        });
      }
    });
  };

  const removeTag = (val?: unknown) => {
    const selected = val as SelectionRow | undefined;
    if (source.dataList.value?.length > 0) {
      const { toggleRowSelection } = table();
      toggleRowSelection(
        source.dataList.value.filter(v => v.pk === selected?.pk)[0],
        false
      );
    }
  };

  const onClear = () => {
    const { clearSelection } = table();
    clearSelection();
    source.selectValue.value = source.multiple() ? [] : undefined;
  };

  return { searchComplete, removeTag, onClear };
}
