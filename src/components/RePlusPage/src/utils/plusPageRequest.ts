import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { fetchAllRows } from "@/utils/fetchAllRows";
import { handleTree } from "@/utils/tree";
import { buildListParams, splitDateRangeFields } from "./listParams";
import type { Ref } from "vue";
import type { BaseApi } from "@/api/base";
import type { ListResult } from "@/api/types";
import type { RePlusPageProps } from "./types";
import type { useI18n } from "vue-i18n";
import type { useBaseColumns } from "./columns";

type TFunction = ReturnType<typeof useI18n>["t"];
type BaseColumnsReturn = ReturnType<typeof useBaseColumns>;

type PageRequestDeps = {
  props: RePlusPageProps;
  emit: (event: string, ...args: unknown[]) => void;
  t: TFunction;
  routeParams: Record<string, unknown>;
  dataList: Ref<unknown[]>;
  loadingStatus: Ref<boolean>;
  /** 列表请求失败原因：框架错误态据此渲染重试入口 */
  loadError: Ref<string>;
  searchFields: Ref<{
    size?: number;
    page?: number;
    [key: string]: unknown;
  }>;
  tablePagination: Ref<NonNullable<RePlusPageProps["pagination"]>>;
  getColumnData: BaseColumnsReturn["getColumnData"];
  columnsInitCallback: () => void;
  fieldsInitCallback: () => void;
  /** 内联元数据只回一侧键时的分离请求回退（另一侧仍用内联载荷） */
  inlineMetaFallbacks?: {
    columns: BaseApi["columns"] | null | undefined;
    fields: BaseApi["fields"] | null | undefined;
  };
};

type ListRequestOptions = {
  /** 首开内联元数据消费（with_meta=1 响应中的 search_columns/search_fields） */
  inline?: boolean;
  /** 内联响应缺元数据键时的一次性回退（旧后端/无元数据 Action 视图集） */
  onInlineMetaMissing?: () => void;
};

/** 查询参数装配：在搜索字段副本上拆日期区间，合并调用方参数后交页面出口改写 */
function buildQueryData(
  searchFields: Record<string, unknown>,
  queryParams: Record<string, unknown>,
  beforeSearchSubmit: RePlusPageProps["beforeSearchSubmit"]
): Record<string, unknown> {
  // 日期区间字段拆分为 _after/_before：在副本上变换，派生键不写回 searchFields
  // （否则会进入我的视图快照/条件摘要，出现重复与未翻译参数名）
  const scopedSearch = { ...searchFields };
  splitDateRangeFields(scopedSearch);
  const params = buildListParams(scopedSearch, queryParams);
  return (beforeSearchSubmit && beforeSearchSubmit(params)) || params;
}

/**
 * 内联元数据消费：只回一侧键时缺的一侧回退分离请求（另一侧仍用内联载荷）；
 * 两侧都缺时交调用方回退分离请求。
 */
function consumeInlineMeta(
  data: NonNullable<ListResult["data"]>,
  deps: PageRequestDeps,
  onInlineMetaMissing: (() => void) | undefined
) {
  if (data.search_columns || data.search_fields) {
    // 单侧缺失时按侧回退到分离请求：只回列不回字段（或反之）时，
    // 缺的一侧不能静默为空
    const columnsMissing = !data.search_columns;
    const fieldsMissing = !data.search_fields;
    deps.getColumnData(
      columnsMissing ? (deps.inlineMetaFallbacks?.columns ?? null) : null,
      fieldsMissing ? (deps.inlineMetaFallbacks?.fields ?? null) : null,
      deps.columnsInitCallback,
      deps.fieldsInitCallback,
      {},
      {},
      {
        search_columns: data.search_columns,
        search_fields: data.search_fields
      }
    );
  } else {
    // 旧后端/未混入元数据 Action：回退分离请求
    onInlineMetaMissing?.();
  }
}

/**
 * 最新一次请求的响应处理：数据 / 总数落位与内联元数据消费。
 * 发出补查时返回 true（调用方提前结束本次回调，补查走完整链路）。
 */
function applyListResponse(
  res: ListResult,
  deps: PageRequestDeps,
  ctx: {
    options: ListRequestOptions;
    isTree: boolean | undefined;
    searchResultFormat: RePlusPageProps["searchResultFormat"];
    handleGetData: (queryParams?: object, options?: ListRequestOptions) => void;
  }
): boolean {
  if (!isSuccess(res) || !res.data) {
    deps.loadError.value = String(res.detail ?? deps.t("results.failed"));
    message(deps.t("results.failedWithDetail", { detail: res.detail }), {
      type: "error"
    });
    return false;
  }
  if (ctx.searchResultFormat && typeof ctx.searchResultFormat === "function") {
    deps.dataList.value = ctx.searchResultFormat(res.data.results);
  } else {
    deps.dataList.value = ctx.isTree
      ? handleTree(res.data.results)
      : res.data.results;
  }
  deps.tablePagination.value.total = res.data.total;
  if (!ctx.options.inline) return false;
  consumeInlineMeta(res.data, deps, ctx.options.onInlineMetaMissing);
  // 跳转承接（全局搜索 / 角色联动 ?x=y）：routeParams 要等内联元数据
  // 装配（fieldsInitCallback）才并入搜索表单，首查发出时尚未携带——
  // 此处补一次带过滤的查询并提前结束本次回调（补查走完整链路）
  if (Object.keys(deps.routeParams).length > 0) {
    ctx.handleGetData();
    return true;
  }
  return false;
}

/**
 * 列表请求编排（自 usePlusPageData.ts 抽出）：搜索字段装配、请求序号防过期、
 * 树形全量拉取与首开内联元数据消费（with_meta=1）。
 */
export function createPageRequest(deps: PageRequestDeps) {
  const { props, t, emit, routeParams, dataList, loadingStatus, loadError } =
    deps;
  const { api, isTree, beforeSearchSubmit, searchResultFormat } = props;
  const { searchFields } = deps;

  // 请求序号：仅接受最新一次请求的响应，避免同页快速切换筛选/分页时旧响应覆盖新列表
  let latestRequestSeq = 0;

  const handleGetData = (
    queryParams = {},
    options: ListRequestOptions = {}
  ): void => {
    // 列表接口是分页数据源的必要条件（缺省时直接收尾 loading，不发起请求）
    if (!api.list) {
      loadingStatus.value = false;
      return;
    }
    const requestSeq = ++latestRequestSeq;
    loadingStatus.value = true;
    loadError.value = "";

    const data = buildQueryData(
      searchFields.value,
      queryParams,
      beforeSearchSubmit
    );

    // 树形列表（菜单/部门等）父子关系不能被分页切断，需全量数据；
    // fetchAllRows 按页循环拉满 total，返回形状与单页响应一致，消费逻辑无需区分
    const request = isTree ? fetchAllRows(api.list, data) : api.list(data);

    request
      .then(res => {
        // 过期响应直接丢弃：不覆盖新数据、不触发 searchComplete、不关闭 loading
        if (requestSeq !== latestRequestSeq) return;
        const requery = applyListResponse(res, deps, {
          options,
          isTree,
          searchResultFormat,
          handleGetData
        });
        if (requery) return;
        emit("searchComplete", {
          routeParams,
          searchFields,
          dataList,
          res
        });
        loadingStatus.value = false;
      })
      .catch(error => {
        // 过期请求的失败同样忽略；其它失败保留 http 层 toast，同时记录原因供内联错误态重试
        if (requestSeq !== latestRequestSeq) return;
        loadError.value = normalizeError(error).detail || t("results.failed");
        loadingStatus.value = false;
      });
  };

  return handleGetData;
}
