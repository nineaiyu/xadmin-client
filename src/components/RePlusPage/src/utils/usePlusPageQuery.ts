import type { Ref } from "vue";
import { usePlusPageData } from "./usePlusPageData";
import { useTableSort } from "./useTableSort";
import type { useBaseColumns } from "./columns";
import type { usePlusPageState } from "./usePlusPageState";
import type { RePlusPageProps } from "./types";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];
type BaseColumnsReturn = ReturnType<typeof useBaseColumns>;
/** 视图状态容器去掉 switchLoadMap / routeParams 后的其余键 */
type ViewState = Omit<
  ReturnType<typeof usePlusPageState>,
  "switchLoadMap" | "routeParams"
>;

/**
 * 列表查询接线（自 hook.tsx 抽出）：请求与分页（usePlusPageData）与
 * 表头排序（useTableSort），数据与分页态取自视图状态容器。
 */
export function usePlusPageQuery({
  props,
  emit,
  t,
  tableRef,
  baseCols,
  viewState,
  routeParams,
  columnsInitCallback
}: {
  props: RePlusPageProps;
  emit: (event: string, ...args: unknown[]) => void;
  t: TFunction;
  tableRef: Ref;
  baseCols: BaseColumnsReturn;
  viewState: ViewState;
  routeParams: Record<string, unknown>;
  columnsInitCallback: () => void;
}) {
  const {
    handleReset,
    handleSearch,
    handleSizeChange,
    handleCurrentChange,
    handleGetData,
    getPageColumn
  } = usePlusPageData({
    props,
    emit,
    t,
    ...viewState,
    routeParams,
    getColumnData: baseCols.getColumnData,
    searchDefaultValue: baseCols.searchDefaultValue,
    columnsInitCallback
  });

  // 表头排序：与搜索区 ordering 同源（未声明 sortable 的页面零变化）
  const { handleSortChange } = useTableSort({
    ...viewState,
    tableRef,
    handleGetData
  });

  return {
    handleReset,
    handleSearch,
    handleSizeChange,
    handleCurrentChange,
    handleGetData,
    getPageColumn,
    handleSortChange
  };
}
