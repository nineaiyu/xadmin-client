import type { DetailResult } from "@/api/types";
import type {
  MarketAdminReview,
  MarketPluginDetail,
  MarketPluginInstalled,
  MarketPluginReview,
  MarketPluginReviewSummary,
  MarketPluginVersion,
  MarketReviewListData,
  MarketReviewModerateResult,
  MarketReviewStatus,
  MarketReviewSubmitResult,
  MarketUpdatesData,
  PluginMarketProblem
} from "./pluginMarketTypes";

export type RawMarketReview = {
  id?: number;
  package_id?: string;
  username?: string;
  user_name?: string;
  rating?: number;
  content?: string;
  status?: MarketReviewStatus;
  created_at?: string;
};

/** 后端详情原始形态（installed_version / granted_permissions / rating / reviews 列表） */
export type RawMarketPluginDetail = Omit<
  MarketPluginDetail,
  "source_id" | "versions" | "installed" | "reviews" | "sources" | "problems"
> & {
  source_id?: number | string | null;
  installed?: MarketPluginInstalled | null;
  installed_version?: string;
  enabled?: boolean;
  granted_permissions?: string[];
  rating?: { average?: number | null; count?: number };
  rating_avg?: number | null;
  rating_count?: number;
  reviews?: RawMarketReview[] | MarketPluginReviewSummary;
  versions?: MarketPluginVersion[];
  sources?: Array<Record<string, unknown>>;
  problems?: PluginMarketProblem[];
};

export type RawMarketUpdate = {
  id?: string;
  package_id?: string;
  name?: string;
  installed_version?: string;
  latest_version?: string;
  source_id?: number | null;
  source_name?: string;
  changelog?: string;
};

function normalizeReview(raw: RawMarketReview): MarketPluginReview {
  return {
    id: Number(raw.id ?? 0),
    user_name: String(raw.user_name ?? raw.username ?? ""),
    rating: Number(raw.rating ?? 0),
    content: String(raw.content ?? ""),
    created_at: String(raw.created_at ?? "")
  };
}

function normalizeAdminReview(raw: RawMarketReview): MarketAdminReview {
  const status =
    raw.status === "hidden"
      ? "hidden"
      : raw.status === "pending"
        ? "pending"
        : "published";
  return {
    id: Number(raw.id ?? 0),
    package_id: String(raw.package_id ?? ""),
    user_name: String(raw.user_name ?? raw.username ?? ""),
    rating: Number(raw.rating ?? 0),
    content: String(raw.content ?? ""),
    status,
    created_at: String(raw.created_at ?? "")
  };
}

function normalizeDetail(raw: RawMarketPluginDetail): MarketPluginDetail {
  const rawReviews = raw.reviews;
  let items: MarketPluginReview[] = [];
  let average: number | null = raw.rating?.average ?? raw.rating_avg ?? null;
  let count = Number(raw.rating?.count ?? raw.rating_count ?? 0);
  if (Array.isArray(rawReviews)) {
    items = rawReviews.map(normalizeReview);
  } else if (rawReviews && typeof rawReviews === "object") {
    items = Array.isArray(rawReviews.items) ? rawReviews.items : [];
    average = rawReviews.average ?? average;
    count = Number(rawReviews.count ?? count);
  }
  if (count === 0) average = null;
  const installed: MarketPluginInstalled | null =
    raw.origin === "builtin"
      ? null
      : raw.installed !== undefined
        ? raw.installed
        : raw.installed_version
          ? {
              version: raw.installed_version,
              enabled: Boolean(raw.enabled),
              granted_permissions: Array.isArray(raw.granted_permissions)
                ? raw.granted_permissions
                : []
            }
          : null;
  return {
    ...raw,
    source_id: typeof raw.source_id === "number" ? raw.source_id : null,
    versions: Array.isArray(raw.versions) ? raw.versions : [],
    installed,
    updatable: Boolean(raw.updatable),
    reviews: { average, count, items },
    sources: (Array.isArray(raw.sources) ? raw.sources : []).map(item => ({
      id: Number(item.id ?? 0),
      name: String(item.name ?? ""),
      source_type: item.source_type === "github" ? "github" : "index"
    })),
    problems: Array.isArray(raw.problems) ? raw.problems : []
  };
}

/** 详情结果适配：后端原始形态 → 前端详情契约（installed / reviews 汇总对象 / user_name） */
export function adaptDetailResult(
  result: DetailResult<RawMarketPluginDetail>
): DetailResult<MarketPluginDetail> {
  return { ...result, data: normalizeDetail(result.data) };
}

/** 更新列表结果适配：后端 package_id → 前端 id */
export function adaptUpdatesResult(
  result: DetailResult<{
    items?: RawMarketUpdate[];
    problems?: PluginMarketProblem[];
  }>
): DetailResult<MarketUpdatesData> {
  return {
    ...result,
    data: {
      items: (result.data.items ?? []).map(item => ({
        id: String(item.id ?? item.package_id ?? ""),
        name: String(item.name ?? ""),
        installed_version: String(item.installed_version ?? ""),
        latest_version: String(item.latest_version ?? ""),
        source_id: typeof item.source_id === "number" ? item.source_id : null,
        source_name: String(item.source_name ?? ""),
        changelog: String(item.changelog ?? "")
      })),
      problems: result.data.problems ?? []
    }
  };
}

/** 评价提交结果适配：review.username → user_name */
export function adaptSubmitReviewResult(
  result: DetailResult<
    Omit<MarketReviewSubmitResult, "review"> & { review?: RawMarketReview }
  >
): DetailResult<MarketReviewSubmitResult> {
  const { review, ...rest } = result.data;
  return {
    ...result,
    data: review ? { ...rest, review: normalizeReview(review) } : rest
  };
}

/** 管理端评价列表适配：username → user_name */
export function adaptReviewListResult(
  result: DetailResult<{
    items?: RawMarketReview[];
    total?: number;
    page?: number;
    page_size?: number;
  }>
): DetailResult<MarketReviewListData> {
  return {
    ...result,
    data: {
      items: (result.data.items ?? []).map(normalizeAdminReview),
      total: Number(result.data.total ?? 0),
      page: Number(result.data.page ?? 1),
      page_size: Number(result.data.page_size ?? 20)
    }
  };
}

/** 评价审核结果适配：username → user_name */
export function adaptModerateReviewResult(
  result: DetailResult<
    Omit<MarketReviewModerateResult, "review"> & { review?: RawMarketReview }
  >
): DetailResult<MarketReviewModerateResult> {
  const { review, ...rest } = result.data;
  return {
    ...result,
    data: review ? { ...rest, review: normalizeAdminReview(review) } : rest
  };
}
