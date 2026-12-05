import { computed, type Component, type Ref } from "vue";
// 注意：这里的列对象在挂载 renderer/computed 之后就地深拷贝，含循环引用——
// 必须用 lodash-es 的 cloneDeep（带环检测）；@pureadmin/utils 的同名实现会爆栈
import { cloneDeep } from "lodash-es";
import Info from "~icons/ri/question-line";
import {
  applyChoicesTruncated,
  buildColumnRule,
  columnDefaultValue,
  detailInputType,
  resolveColumnLabel
} from "./columnRules";
import {
  getDetailRenderer,
  getFormRenderer,
  getSearchRenderer
} from "./registry";
import { detailFallbackRenderer } from "./renderers-detail";
import { formatAddOrEditOptions } from "./renders";
import type { BaseApi } from "@/api/base";
import type { SearchColumnsResult, SearchFieldsResult } from "@/api/types";
import type { PageColumn, PlusColumnContext, PlusColumnMeta } from "./types";

/** 列装配依赖：i18n / 页面语言包 / 自定义搜索组件与七个列集合（响应式引用） */
export type ColumnAssemblyDeps = {
  t: PlusColumnContext["t"];
  te: PlusColumnContext["te"];
  localeName: string;
  apiSearchComponents: Record<string, Component>;
  addOrEditRules: Ref<Record<string, unknown>>;
  addOrEditColumns: Ref<PageColumn[]>;
  addOrEditDefaultValue: Ref<Record<string, unknown>>;
  searchColumns: Ref<PageColumn[]>;
  searchDefaultValue: Ref<Record<string, unknown>>;
  listColumns: Ref<PageColumn[]>;
  detailColumns: Ref<PageColumn[]>;
};

type ColumnsCallback =
  | ((payload: {
      listColumns: Ref<PageColumn[]>;
      detailColumns: Ref<PageColumn[]>;
      addOrEditRules: Ref<Record<string, unknown>>;
      addOrEditColumns: Ref<PageColumn[]>;
      addOrEditDefaultValue: Ref<Record<string, unknown>>;
    }) => void)
  | null;

type FieldsCallback =
  | ((payload: {
      searchDefaultValue: Ref<Record<string, unknown>>;
      searchColumns: Ref<PageColumn[]>;
    }) => void)
  | null;

type InlineMeta = {
  search_columns?: SearchColumnsResult["data"];
  search_fields?: SearchFieldsResult["data"];
};

/**
 * 列对象克隆：`options` 为 computed（语言切换需响应式重算），cloneDeep 会连
 * ComputedRef 的 effect 图一起深拷贝并冻结依赖；此处保持 options 引用，其余深拷贝。
 */
function cloneColumn(item: PageColumn): PageColumn {
  const clone = cloneDeep({ ...item, options: undefined });
  if (item.options !== undefined) clone.options = item.options;
  return clone;
}

/** 组装列渲染器上下文 */
const buildContext = (
  deps: ColumnAssemblyDeps,
  column: PlusColumnMeta
): PlusColumnContext => ({
  column,
  t: deps.t,
  te: deps.te,
  localeName: deps.localeName,
  apiSearchComponents: deps.apiSearchComponents
});

/** 搜索字段装配为搜索列（options 为计算引用，语言切换时随词条重算） */
function formatSearchColumns(
  columns: SearchFieldsResult["data"],
  deps: ColumnAssemblyDeps
) {
  columns.forEach(column => {
    const item: PageColumn = {
      _column: column,
      label: resolveColumnLabel(deps, column),
      prop: column.key,
      tooltip: column?.help_text,
      options: computed(() => formatAddOrEditOptions(column.choices ?? [])),
      valueType: "input",
      fieldProps: {},
      hideInForm: true,
      hideInTable: true
    };
    getSearchRenderer(column.input_type)(item, buildContext(deps, column));
    applyChoicesTruncated(column, item);
    deps.searchDefaultValue.value[column.key] = column?.default;
    deps.searchColumns.value.push(item);
  });
}

/** 表单校验规则：按列表元数据生成（只读列同样登记，不随表单列集合裁剪） */
function formatAddOrEditRules(
  column: SearchColumnsResult["data"][0],
  deps: ColumnAssemblyDeps
) {
  deps.addOrEditRules.value[column.key] = buildColumnRule(
    column,
    resolveColumnLabel(deps, column)
  );
}

/**
 * 列表元数据装配为表单 / 详情 / 列表三类列：只读列不进表单、只写列不进详情与列表，
 * 默认值按元数据声明记录，列表列按 `table_show` 排序并透传排序与受控筛选能力。
 */
function formatAddOrEditColumns(
  columns: SearchColumnsResult["data"],
  deps: ColumnAssemblyDeps
) {
  columns.forEach(column => {
    formatAddOrEditRules(column, deps);
    const item: PageColumn = {
      _column: column,
      prop: column.key,
      label: resolveColumnLabel(deps, column),
      tooltip: column?.help_text,
      minWidth: 120,
      fieldProps: {
        maxlength: column?.max_length,
        showWordLimit: true,
        multiple: column?.multiple
      },
      hideInSearch: true,
      hideInTable: false,
      // pure-table ****** start
      showOverflowTooltip: true,
      cellRenderer: ({ row }) => {
        const value = row[column.key];
        if (value !== null && typeof value === "object") {
          // 对象/数组值（未登记渲染器）在列表侧也要可诊断，并降级为 JSON 文本
          if (import.meta.env.DEV) {
            console.warn(
              `[RePlusPage] 字段 "${column.key}"（input_type=${column.input_type}）无列表渲染器，对象值已降级为 JSON 文本`
            );
          }
          const text = JSON.stringify(value);
          return <span v-copy={text}>{text}</span>;
        }
        return <span v-copy={value}>{value}</span>;
      }
      // pure-table ****** end
    };
    // pure-table ****** start
    if (column?.help_text) {
      item["headerRenderer"] = () => (
        <span class="flex-c">
          {item.label}
          <iconifyIconOffline
            icon={Info}
            class={["ml-1"]}
            v-tippy={{
              content: column?.help_text
            }}
          />
        </span>
      );
    }
    // pure-table ****** end
    getFormRenderer(column.input_type)(item, buildContext(deps, column));
    applyChoicesTruncated(column, item);

    if (column.key === "description") {
      item.valueType = "textarea";
      item["fieldProps"] = { autosize: { minRows: 3 } };
    }
    if (!column.read_only) {
      deps.addOrEditColumns.value.push(cloneColumn(item));
    }

    if (column.hasOwnProperty("default")) {
      deps.addOrEditDefaultValue.value[column.key] = columnDefaultValue(column);
    }
    if (!column.write_only) {
      const detailRenderer =
        getDetailRenderer(detailInputType(column)) ?? detailFallbackRenderer;
      detailRenderer(item, buildContext(deps, column));
      deps.detailColumns.value.push(cloneColumn(item));
      if (column.table_show) {
        const tableItem = cloneColumn(item);
        // 表头排序：仅元数据声明 sortable 的列开启，排序走服务端 ordering 参数
        if (column.sortable) tableItem.sortable = "custom";
        // 受控高级筛选：透传字段级可用 lookup（未下发的字段不进入候选）
        if (column.lookups?.length) tableItem.lookups = column.lookups;
        deps.listColumns.value.push(tableItem);
      }
    }
  });
  // table_show 可能缺失：兜底 0，避免 NaN 参与相减导致排序结果不稳定
  deps.listColumns.value = deps.listColumns.value.sort(
    (a, b) => (a._column.table_show ?? 0) - (b._column.table_show ?? 0)
  );
}

/** 搜索字段装配：内联载荷优先，否则走分离请求；回调在装配后触发（失败也触发，页面据此收尾） */
async function loadSearchFields({
  deps,
  apiFields,
  fieldsParams,
  fieldsCallback,
  inlineFields
}: {
  deps: ColumnAssemblyDeps;
  apiFields: BaseApi["fields"] | null | undefined;
  fieldsParams: object;
  fieldsCallback: FieldsCallback;
  inlineFields: SearchFieldsResult["data"] | undefined;
}) {
  if (inlineFields) {
    deps.searchColumns.value.splice(0, deps.searchColumns.value.length);
    formatSearchColumns(inlineFields, deps);
    if (fieldsCallback) {
      fieldsCallback({
        searchDefaultValue: deps.searchDefaultValue,
        searchColumns: deps.searchColumns
      });
    }
  } else if (apiFields) {
    try {
      const res = await apiFields(fieldsParams);
      deps.searchColumns.value.splice(0, deps.searchColumns.value.length);
      formatSearchColumns(res.data, deps);
    } catch {
      // search-fields 失败不阻断列表：保持空搜索区，请求层已统一提示；
      // 不重抛可避免调用方出现 unhandled rejection
    }
    if (fieldsCallback) {
      fieldsCallback({
        searchDefaultValue: deps.searchDefaultValue,
        searchColumns: deps.searchColumns
      });
    }
  }
}

/** 列表元数据装配：内联载荷优先，否则走分离请求；装配前清空三类列集合 */
async function loadColumns({
  deps,
  apiColumns,
  columnsParams,
  columnsCallback,
  inlineColumns
}: {
  deps: ColumnAssemblyDeps;
  apiColumns: BaseApi["columns"] | null | undefined;
  columnsParams: object;
  columnsCallback: ColumnsCallback;
  inlineColumns: SearchColumnsResult["data"] | undefined;
}) {
  if (inlineColumns) {
    deps.detailColumns.value.splice(0, deps.detailColumns.value.length);
    deps.addOrEditColumns.value.splice(0, deps.addOrEditColumns.value.length);
    deps.listColumns.value.splice(0, deps.listColumns.value.length);
    formatAddOrEditColumns(inlineColumns, deps);
    if (columnsCallback) {
      columnsCallback({
        listColumns: deps.listColumns,
        detailColumns: deps.detailColumns,
        addOrEditRules: deps.addOrEditRules,
        addOrEditColumns: deps.addOrEditColumns,
        addOrEditDefaultValue: deps.addOrEditDefaultValue
      });
    }
  } else if (apiColumns) {
    try {
      const res = await apiColumns(columnsParams);
      deps.detailColumns.value.splice(0, deps.detailColumns.value.length);
      deps.addOrEditColumns.value.splice(0, deps.addOrEditColumns.value.length);
      deps.listColumns.value.splice(0, deps.listColumns.value.length);
      formatAddOrEditColumns(res.data, deps);
    } catch {
      // search-columns 失败不阻断列表：保持空列（列表区仍可渲染、可重试），
      // 请求层已统一提示；不重抛可避免调用方出现 unhandled rejection
    }
    if (columnsCallback) {
      columnsCallback({
        listColumns: deps.listColumns,
        detailColumns: deps.detailColumns,
        addOrEditRules: deps.addOrEditRules,
        addOrEditColumns: deps.addOrEditColumns,
        addOrEditDefaultValue: deps.addOrEditDefaultValue
      });
    }
  }
}

/**
 * 列元数据取数入口：搜索字段与列表元数据各自解析（内联优先、缺侧回退分离请求），
 * 回调分侧触发；页面在首次渲染时调用（见 useBaseColumns）。
 */
export function createGetColumnData(deps: ColumnAssemblyDeps) {
  return async (
    apiColumns: BaseApi["columns"] | null | undefined,
    apiFields: BaseApi["fields"] | null | undefined,
    columnsCallback: ColumnsCallback = null,
    fieldsCallback: FieldsCallback = null,
    columnsParams: object = {},
    fieldsParams: object = {},
    inlineMeta?: InlineMeta
  ) => {
    await loadSearchFields({
      deps,
      apiFields,
      fieldsParams,
      fieldsCallback,
      inlineFields: inlineMeta?.search_fields
    });
    await loadColumns({
      deps,
      apiColumns,
      columnsParams,
      columnsCallback,
      inlineColumns: inlineMeta?.search_columns
    });
  };
}
