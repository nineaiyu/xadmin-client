import { preferenceDefaults } from "@/store/modules/siteConfigFields";

/** 平台配置转普通对象：注册表按服务端键动态取值。 */
const platformSource = (config: PlatformConfigs) =>
  Object.fromEntries(Object.entries(config ?? {}));

/** 语言命名空间缺省（本地存储 / 注入共用）。 */
export function buildLocaleDefaults(
  config: PlatformConfigs
): ResponsiveStorage["locale"] {
  return preferenceDefaults(
    "locale",
    platformSource(config)
  ) as ResponsiveStorage["locale"];
}

/** 布局命名空间缺省（本地初始化 / 注入共用）。 */
export function buildLayoutDefaults(
  config: PlatformConfigs
): ResponsiveStorage["layout"] {
  return preferenceDefaults(
    "layout",
    platformSource(config)
  ) as ResponsiveStorage["layout"];
}

/**
 * 界面偏好（`configure` 命名空间）缺省值构建：单一来源是
 * `store/modules/siteConfigFields` 的偏好注册表（服务端键 / 本地键 / 缺省值同源）。
 *
 * `includeTitle`：注入链路（`utils/responsive.ts` 的首屏缺省）包含站点标题；
 * 布局初始化链路剔除（品牌区自行回落 platform-config 的 Title，不把空串写进本地存储）。
 */
export function buildConfigureDefaults(
  config: PlatformConfigs,
  options: { includeTitle?: boolean } = {}
): ResponsiveStorage["configure"] {
  const defaults = preferenceDefaults(
    "configure",
    platformSource(config)
  ) as ResponsiveStorage["configure"];
  if (options.includeTitle) return defaults;
  const { title: _title, ...withoutTitle } = defaults;
  return withoutTitle;
}
