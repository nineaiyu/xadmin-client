import { BaseRequest } from "@/api/base";
import type { DetailResult } from "@/api/types";
import {
  adaptDetailResult,
  adaptModerateReviewResult,
  adaptReviewListResult,
  adaptSubmitReviewResult,
  adaptUpdatesResult,
  type RawMarketPluginDetail,
  type RawMarketReview,
  type RawMarketUpdate
} from "./pluginMarketAdapter";
import type {
  MarketCatalogData,
  MarketCatalogQuery,
  MarketInstallPayload,
  MarketInstallResult,
  MarketReviewListQuery,
  MarketReviewModerateResult,
  MarketReviewModerationStatus,
  MarketReviewPayload,
  MarketReviewSubmitResult,
  MarketSourceListData,
  MarketSourceResult,
  MarketSourceWritePayload,
  MarketUpgradePayload,
  PluginMarketProblem
} from "./pluginMarketTypes";

export type * from "./pluginMarketTypes";

/**
 * 插件市场面板自行展示错误（toast 一次 + 内联 detail/problems），
 * 请求跳过全局错误提示避免重复弹窗。
 */
const QUIET_REQUEST_CONFIG = { skipErrorMessage: true };

class PluginMarketApi extends BaseRequest {
  /** 聚合目录（检索 / 源 / 分类 / 来源 / 安装态 / 排序 / 分页） */
  catalog = (params: MarketCatalogQuery = {}) => {
    return this.request<DetailResult<MarketCatalogData>>(
      "get",
      params,
      {},
      `${this.baseApi}/catalog`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 插件详情（多源合并、全部版本、安装态、评价、源问题） */
  detail = (packageId: string, params: { source_id?: number } = {}) => {
    return this.request<DetailResult<RawMarketPluginDetail>>(
      "get",
      params,
      {},
      `${this.baseApi}/plugins/${encodeURIComponent(packageId)}`,
      QUIET_REQUEST_CONFIG
    ).then(adaptDetailResult);
  };

  /** 已安装运行时插件的可更新列表 */
  updates = () => {
    return this.request<
      DetailResult<{
        items?: RawMarketUpdate[];
        problems?: PluginMarketProblem[];
      }>
    >("get", {}, {}, `${this.baseApi}/updates`, QUIET_REQUEST_CONFIG).then(
      adaptUpdatesResult
    );
  };

  /** 在线安装（下载 → 摘要 / 验签 → 授权 → 启用） */
  install = (data: MarketInstallPayload) => {
    return this.request<DetailResult<MarketInstallResult>>(
      "post",
      {},
      data,
      `${this.baseApi}/install`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 在线升级（保留启用态） */
  upgrade = (data: MarketUpgradePayload) => {
    return this.request<DetailResult<MarketInstallResult>>(
      "post",
      {},
      data,
      `${this.baseApi}/upgrade`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 插件源列表 */
  sources = () => {
    return this.request<DetailResult<MarketSourceListData>>(
      "get",
      {},
      {},
      `${this.baseApi}/sources`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 新建插件源 */
  createSource = (data: MarketSourceWritePayload) => {
    return this.request<DetailResult<MarketSourceResult>>(
      "post",
      {},
      data,
      `${this.baseApi}/sources`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 更新插件源（官方源仅可改 enabled） */
  updateSource = (id: number, data: MarketSourceWritePayload) => {
    return this.request<DetailResult<MarketSourceResult>>(
      "patch",
      {},
      data,
      `${this.baseApi}/sources/${encodeURIComponent(String(id))}`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 删除插件源（官方源不可删） */
  removeSource = (id: number) => {
    return this.request<DetailResult<MarketSourceResult>>(
      "delete",
      {},
      {},
      `${this.baseApi}/sources/${encodeURIComponent(String(id))}`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 立即刷新单个插件源 */
  refreshSource = (id: number) => {
    return this.request<DetailResult<MarketSourceResult>>(
      "post",
      {},
      {},
      `${this.baseApi}/sources/${encodeURIComponent(String(id))}/refresh`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 测试连接（仅探测解析不落库） */
  testSource = (id: number) => {
    return this.request<DetailResult<MarketSourceResult>>(
      "post",
      {},
      {},
      `${this.baseApi}/sources/${encodeURIComponent(String(id))}/test`,
      QUIET_REQUEST_CONFIG
    );
  };

  /** 新增 / 更新本人对插件的评价 */
  submitReview = (packageId: string, data: MarketReviewPayload) => {
    return this.request<
      DetailResult<
        Omit<MarketReviewSubmitResult, "review"> & { review?: RawMarketReview }
      >
    >(
      "post",
      {},
      data,
      `${this.baseApi}/plugins/${encodeURIComponent(packageId)}/reviews`,
      QUIET_REQUEST_CONFIG
    ).then(adaptSubmitReviewResult);
  };

  /** 管理端评价列表（状态 / 插件 / 分页） */
  listReviews = (params: MarketReviewListQuery = {}) => {
    return this.request<
      DetailResult<{
        items?: RawMarketReview[];
        total?: number;
        page?: number;
        page_size?: number;
      }>
    >("get", params, {}, `${this.baseApi}/reviews`, QUIET_REQUEST_CONFIG).then(
      adaptReviewListResult
    );
  };

  /** 审核评价（展示 / 隐藏） */
  moderateReview = (
    id: number,
    data: { status: MarketReviewModerationStatus }
  ) => {
    return this.request<
      DetailResult<
        Omit<MarketReviewModerateResult, "review"> & {
          review?: RawMarketReview;
        }
      >
    >(
      "patch",
      {},
      data,
      `${this.baseApi}/reviews/${encodeURIComponent(String(id))}`,
      QUIET_REQUEST_CONFIG
    ).then(adaptModerateReviewResult);
  };
}

export const pluginMarketApi = new PluginMarketApi("/api/xadmin/plugin-market");
