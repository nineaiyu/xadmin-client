import { computed, nextTick, reactive, type Ref, ref, unref } from "vue";
import type { PaginationProps } from "@pureadmin/table";
import { isArray } from "@pureadmin/utils";
import { useI18n } from "vue-i18n";
import {
  createPagination,
  formatValue,
  mergeSelection,
  selectedPkOf,
  type SelectionRow
} from "./selection";
import { useTableSelectionSync } from "./useTableSelection";
import type { PlusSearchProps } from "./types";

/**
 * 实体搜索下拉的选中编排：把内嵌列表的勾选、取数完成、行点击接到 v-model 上。
 * 选中集合的合并、单选高亮判定与分页缺省是纯函数，见 selection；
 * 经列表实例驱动勾选的三个动作见 useTableSelection。
 */
export function usePlusSearch(
  selectRef: Ref,
  tableRef: Ref,
  selectValue: Ref,
  props: PlusSearchProps
) {
  const { pagination, valueProps, isTree } = props;
  const dataList = ref<SelectionRow[]>([]);
  /** 展示字段名（valueProps.label 支持字符串/Ref，统一取值兜底 "label"） */
  const labelKey = computed(() => unref(valueProps?.label) ?? "label");
  /** 已选集合的主键字段 */
  const valueKey = () => valueProps?.value ?? "pk";
  const { t } = useI18n();

  const defaultPagination = reactive<PaginationProps>(
    createPagination(pagination, isTree)
  );

  /** 多选形态（v-model 为数组）下把一轮勾选变化合并进已选集合 */
  const handleSelectionChange = (val: SelectionRow[]) => {
    nextTick(() => {
      if (!isArray(selectValue.value)) return;
      const merged = mergeSelection({
        val,
        dataList: dataList.value,
        selected: selectValue.value,
        labelKey: labelKey.value,
        valueKey: valueKey()
      });
      if (merged !== selectValue.value) selectValue.value = merged;
    });
  };

  const { searchComplete, removeTag, onClear } = useTableSelectionSync(
    tableRef,
    {
      dataList,
      selectValue,
      valueKey,
      multiple: () => Boolean(props.multiple)
    }
  );

  /**
   * 确定：关闭下拉并失焦。
   *
   * 只调用 `el-select` 的公开方法 `blur()`（内部同步收起面板再失焦），
   * 不再读写 `expanded` / `visible` 这类非公开状态——EP 升级改名即静默失效。
   */
  const onSure = async () => {
    await nextTick();
    selectRef.value?.blur();
  };

  const rowStyle = ({ row: { pk } }: { row: SelectionRow }) => ({
    cursor: "pointer",
    background:
      pk === selectedPkOf(selectValue.value) ? "var(--el-fill-color-light)" : ""
  });

  const handleRowClick = (row: SelectionRow) => {
    if (props.multiple) {
      return;
    }
    selectValue.value = {
      pk: row.pk,
      label: formatValue(row, labelKey.value)
    };
  };

  return {
    t,
    selectValue,
    defaultPagination,
    onSure,
    onClear,
    rowStyle,
    removeTag,
    searchComplete,
    handleRowClick,
    handleSelectionChange
  };
}
