/** 插件市场问题条目（源扫描 / 安装 / 评价等失败原因） */
export type PluginMarketProblem = {
  code: string;
  message: string;
  package?: string;
  module?: string;
  path?: string;
};

/** 可持久化的插件源类型（内置包为虚拟来源，不落源表） */
export type PluginMarketSourceType = "index" | "github";

/** 目录条目来源类型（内置包 / 索引源 / GitHub 源） */
export type MarketCatalogSourceType = "builtin" | PluginMarketSourceType;

/** 目录条目归属（官方内置包 / 运行时插件） */
export type PluginMarketOrigin = "builtin" | "runtime";

/** 目录排序方式 */
export type PluginMarketSort = "relevance" | "name" | "updated" | "rating";

/** 插件源扩展配置（index 的 allowed_hosts；github 的 repo / asset_pattern 等） */
export type MarketSourceConfig = {
  repo?: string;
  asset_pattern?: string;
  include_prereleases?: boolean;
  max_releases?: number;
  token_setting_key?: string;
  allowed_hosts?: string[];
};

/** 目录响应内的插件源摘要 */
export type MarketSourceSummary = {
  id: number;
  name: string;
  source_type: PluginMarketSourceType;
  enabled: boolean;
  last_refreshed_at: string | null;
  last_error: string;
};

/** 插件市场目录条目 */
export type MarketCatalogItem = {
  id: string;
  name: string;
  summary: string;
  latest_version: string;
  author: string;
  license: string;
  homepage: string;
  repository: string;
  icon: string;
  categories: string[];
  tags: string[];
  source_id: number | null;
  source_name: string;
  source_type: MarketCatalogSourceType;
  origin: PluginMarketOrigin;
  installed_version: string | null;
  enabled: boolean | null;
  updatable: boolean;
  rating_avg: number | null;
  rating_count: number;
};

/** 目录查询参数 */
export type MarketCatalogQuery = {
  q?: string;
  source_id?: number;
  category?: string;
  origin?: PluginMarketOrigin | "all";
  installed?: boolean;
  updatable?: boolean;
  sort?: PluginMarketSort;
  page?: number;
  page_size?: number;
};

/** 目录列表载荷 */
export type MarketCatalogData = {
  items: MarketCatalogItem[];
  total: number;
  page: number;
  page_size: number;
  sources: MarketSourceSummary[];
  refreshing: boolean;
};

/** 版本声明的 SDK 兼容范围 */
export type MarketPluginSdk = {
  backend?: string;
  frontend?: string;
};

/** 插件版本元数据 */
export type MarketPluginVersion = {
  version: string;
  host: string;
  sdk: MarketPluginSdk | null;
  published_at: string;
  size: number;
  sha256: string;
  permissions: string[];
  changelog: string;
  deprecated: boolean;
  compatible: boolean;
};

/** 详情内的用户评价条目 */
export type MarketPluginReview = {
  id: number;
  user_name: string;
  rating: number;
  content: string;
  created_at: string;
};

/** 本机已安装状态 */
export type MarketPluginInstalled = {
  version: string;
  enabled: boolean;
  path?: string;
  source?: string;
  granted_permissions: string[];
};

/** 评价汇总与最近评价 */
export type MarketPluginReviewSummary = {
  average: number | null;
  count: number;
  items: MarketPluginReview[];
};

/** 详情内可选插件源 */
export type MarketPluginDetailSource = {
  id: number;
  name: string;
  source_type: MarketCatalogSourceType;
};

/** 插件详情载荷 */
export type MarketPluginDetail = {
  id: string;
  name: string;
  summary: string;
  description: string;
  latest_version: string;
  author: string;
  license: string;
  homepage: string;
  repository: string;
  icon: string;
  categories: string[];
  tags: string[];
  source_id: number | null;
  source_name: string;
  source_type: MarketCatalogSourceType;
  origin: PluginMarketOrigin;
  versions: MarketPluginVersion[];
  installed: MarketPluginInstalled | null;
  updatable: boolean;
  reviews: MarketPluginReviewSummary;
  sources: MarketPluginDetailSource[];
  problems: PluginMarketProblem[];
};

/** 可更新条目 */
export type MarketUpdateItem = {
  id: string;
  name: string;
  installed_version: string;
  latest_version: string;
  source_id: number | null;
  source_name: string;
  changelog: string;
};

/** 更新检测载荷 */
export type MarketUpdatesData = {
  items: MarketUpdateItem[];
  problems: PluginMarketProblem[];
};

/** 市场安装请求体 */
export type MarketInstallPayload = {
  source_id: number;
  package_id: string;
  version?: string;
  enable?: boolean;
  force?: boolean;
};

/** 市场升级请求体 */
export type MarketUpgradePayload = {
  source_id: number;
  package_id: string;
  version?: string;
};

/** 安装 / 升级结果载荷（与宿主安装返回形态保持一致） */
export type MarketInstallResult = {
  ok: boolean;
  action?: string;
  id?: string;
  package_id?: string;
  version?: string;
  path?: string;
  enabled?: boolean;
  error?: string;
  problems?: PluginMarketProblem[];
  [key: string]: unknown;
};

/** 插件源条目 */
export type MarketSourceItem = {
  id: number;
  name: string;
  source_type: PluginMarketSourceType;
  url: string;
  enabled: boolean;
  allow_private_network: boolean;
  is_system: boolean;
  priority: number;
  last_refreshed_at: string | null;
  last_error: string;
  token_configured: boolean;
  config?: MarketSourceConfig;
};

/** 新建 / 更新插件源请求体 */
export type MarketSourceWritePayload = {
  name?: string;
  source_type?: PluginMarketSourceType;
  url?: string;
  config?: MarketSourceConfig;
  allow_private_network?: boolean;
  enabled?: boolean;
  priority?: number;
};

/** 插件源列表载荷 */
export type MarketSourceListData = {
  sources: MarketSourceItem[];
};

/** 插件源操作结果载荷（新建 / 更新 / 刷新 / 测试共用） */
export type MarketSourceResult = {
  ok: boolean;
  source?: MarketSourceItem;
  entries?: number;
  error?: string;
  problems?: PluginMarketProblem[];
};

/** 评价状态（pending 仅先审后发开启时出现） */
export type MarketReviewStatus = "pending" | "published" | "hidden";

/** 评价审核目标状态 */
export type MarketReviewModerationStatus = "published" | "hidden";

/** 管理端评价条目 */
export type MarketAdminReview = {
  id: number;
  package_id: string;
  user_name: string;
  rating: number;
  content: string;
  status: MarketReviewStatus;
  created_at: string;
};

/** 管理端评价列表查询参数 */
export type MarketReviewListQuery = {
  status?: MarketReviewStatus;
  package_id?: string;
  page?: number;
  page_size?: number;
};

/** 管理端评价列表载荷 */
export type MarketReviewListData = {
  items: MarketAdminReview[];
  total: number;
  page: number;
  page_size: number;
};

/** 提交评价请求体 */
export type MarketReviewPayload = {
  rating: number;
  content: string;
};

/** 提交评价结果载荷 */
export type MarketReviewSubmitResult = {
  ok: boolean;
  review?: MarketPluginReview;
  error?: string;
  problems?: PluginMarketProblem[];
};

/** 审核评价结果载荷 */
export type MarketReviewModerateResult = {
  ok: boolean;
  review?: MarketAdminReview;
  error?: string;
  problems?: PluginMarketProblem[];
};
