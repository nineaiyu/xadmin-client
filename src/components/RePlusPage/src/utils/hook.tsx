import { onMounted, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import type { RePlusPageProps } from "./types";
import { useBaseColumns } from "./columns";
import { usePlusPageColumns } from "./usePlusPageColumns";
import { usePlusPageQuery } from "./usePlusPageQuery";
import { usePlusPageForm } from "./usePlusPageForm";
import { usePlusPageButtons } from "./usePlusPageButtons";
import { usePlusPageState } from "./usePlusPageState";

/** RePlusPage 视图组装入口（行为与返回契约不变）：六个子 hook 的接线 */
export function usePlusPage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Vue EmitFn 交叉类型在参数逆变下需 any 才能收宽
  emit: (...args: any[]) => void,
  tableRef: Ref,
  props: RePlusPageProps
) {
  const { immediate, localeName } = props;
  const route = useRoute();
  const { t, te } = useI18n();
  const baseCols = useBaseColumns(localeName ?? "");
  const { listColumns, searchColumns } = baseCols;

  const state = usePlusPageState({
    props,
    emit,
    tableRef,
    route,
    t,
    te,
    listColumns
  });
  const { switchLoadMap, routeParams, ...viewState } = state;

  // 列表列渲染：操作列需要 buttons（其依赖 data/form 动作），经 getter 延迟取值
  const { formatColumnsRender } = usePlusPageColumns({
    props,
    t,
    te,
    ...baseCols,
    switchLoadMap,
    getOperationButtons: () => buttons.operationButtons.value
  });

  // 请求 / 分页 / 表头排序（数据与分页态取自视图状态容器）
  const {
    handleReset,
    handleSearch,
    handleSizeChange,
    handleCurrentChange,
    handleGetData,
    getPageColumn,
    handleSortChange
  } = usePlusPageQuery({
    props,
    emit,
    t,
    tableRef,
    baseCols,
    viewState,
    routeParams,
    columnsInitCallback: formatColumnsRender
  });

  // 表单与详情（pageTitle / selectedNum / onSelectionCancel / getSelectPks 取自视图状态）
  const formActions = usePlusPageForm({
    props,
    t,
    ...baseCols,
    ...viewState,
    handleGetData
  });
  const { handleAddOrEdit, handleDetail, handleDelete } = formActions;

  // 默认按钮组
  const buttons = usePlusPageButtons({
    props,
    t,
    treeProps: state.treeProps,
    searchFields: state.searchFields,
    handleGetData,
    getSelectPks: state.getSelectPks,
    handleAddOrEdit,
    handleDelete,
    handleDetail
  });

  onMounted(() => getPageColumn(!!immediate));

  return {
    t,
    ...viewState,
    listColumns,
    searchColumns,
    tableBarButtons: buttons.tableBarButtons,
    operationButtons: buttons.operationButtons,
    viewedRowClassName: buttons.viewedRowClassName,
    handleReset,
    handleSearch,
    getPageColumn,
    handleGetData,
    ...formActions,
    handleSizeChange,
    handleCurrentChange,
    handleSortChange
  };
}
