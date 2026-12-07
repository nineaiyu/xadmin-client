/**
 * 界面偏好（`configure` 命名空间）缺省值构建：`$storage.configure` 未初始化时，
 * 由 `platform-config.json`（经 `$config` 注入）填充默认值。
 *
 * 字段与 `public/platform-config.json`、`types/global.d.ts` 的 `PlatformConfigs`
 * 及后端 `WEB_SITE_CONFIG` 种子一一对应；新增偏好时按「九处登记」同步
 * （漂移守护：`src/utils/__tests__/preferenceFieldSync.spec.ts`）。
 */

type Configure = ResponsiveStorage["configure"];

/** 整站观感与品牌：登录页布局 / 整站效果 / 页脚 / 品牌区 / 时区 */
function siteDefaults(config: PlatformConfigs) {
  return {
    authPageLayout: config?.AuthPageLayout ?? "panel-left",
    grey: config?.Grey ?? false,
    weak: config?.Weak ?? false,
    hideTabs: config?.HideTabs ?? false,
    // 缺省与 platform-config.json / WEB_SITE_CONFIG 种子一致：默认显示页脚
    hideFooter: config.HideFooter ?? false,
    footerFixed: config.FooterFixed ?? false,
    footerHeight: config.FooterHeight ?? 0,
    // 站点标题：platform-config 的 Title 作为缺省；布局初始化链路按 includeTitle 剔除
    title: config?.Title ?? "",
    showLogo: config?.ShowLogo ?? true,
    logoSource: config?.LogoSource ?? "",
    logoShowText: config?.LogoShowText ?? true,
    logoFit: config?.LogoFit ?? "contain",
    logoMode: config?.LogoMode ?? "icon",
    fullLogoHeight: config?.FullLogoHeight ?? 32,
    logoSourceDark: config?.LogoSourceDark ?? "",
    timezone: config?.Timezone ?? ""
  } satisfies Configure;
}

/** 外观与导航：页签样式 / 页签缓存 / 紧凑 / 圆角字号 / 主题预设 / 导航风格 / 半暗 / 语义色 */
function appearanceDefaults(config: PlatformConfigs) {
  return {
    tagsStyle: config?.TagsStyle ?? "chrome",
    multiTagsCache: config?.MultiTagsCache ?? false,
    stretch: config?.Stretch ?? false,
    headerAutoHide: config?.HeaderAutoHide ?? false,
    compactMode: config?.CompactMode ?? false,
    uiSize: config?.UiSize ?? "default",
    radius: config?.Radius ?? "default",
    fontScale: config?.FontScale ?? "default",
    fontScaleCustom: config?.FontScaleCustom ?? 14,
    themePreset: config?.ThemePreset ?? "default",
    navigationStyle: config?.NavigationStyle ?? "rounded",
    navigationSplit: config?.NavigationSplit ?? true,
    sidebarAccordion: config?.SidebarAccordion ?? true,
    sidebarCollapseButton: config?.SidebarCollapseButton ?? true,
    semiDarkSidebar: config?.SemiDarkSidebar ?? false,
    semiDarkHeader: config?.SemiDarkHeader ?? false,
    semiDarkSidebarSub: config?.SemiDarkSidebarSub ?? false,
    successColor: config?.SuccessColor ?? "",
    warningColor: config?.WarningColor ?? "",
    dangerColor: config?.DangerColor ?? ""
  } satisfies Configure;
}

/** 布局框架件：侧栏 / 顶栏 / 面包屑 / 导航栏组件 / 顶栏菜单对齐 */
function frameDefaults(config: PlatformConfigs) {
  return {
    sidebarWidth: config?.SidebarWidth ?? 224,
    sidebarExpandOnHover: config?.SidebarExpandOnHover ?? true,
    sidebarDraggable: config?.SidebarDraggable ?? false,
    sidebarCollapsedShowTitle: config?.SidebarCollapsedShowTitle ?? false,
    sidebarAutoActivateChild: config?.SidebarAutoActivateChild ?? false,
    headerFixed: config?.HeaderFixed ?? true,
    headerMode: config?.HeaderMode ?? "",
    headerHidden: config?.HeaderHidden ?? false,
    breadcrumbVisible: config?.BreadcrumbVisible ?? true,
    breadcrumbShowIcon: config?.BreadcrumbShowIcon ?? true,
    breadcrumbShowHome: config?.BreadcrumbShowHome ?? false,
    breadcrumbHideOnlyOne: config?.BreadcrumbHideOnlyOne ?? false,
    breadcrumbStyle: config?.BreadcrumbStyle ?? "normal",
    maxTagsCount: config?.MaxTagsCount ?? 0,
    navbarSearch: config?.NavbarSearch ?? true,
    navbarLanguage: config?.NavbarLanguage ?? true,
    navbarFullscreen: config?.NavbarFullscreen ?? true,
    navbarLock: config?.NavbarLock ?? true,
    navbarNotice: config?.NavbarNotice ?? true,
    navbarRefresh: config?.NavbarRefresh ?? true,
    navbarSidebarToggle: config?.NavbarSidebarToggle ?? false,
    navbarThemeToggle: config?.NavbarThemeToggle ?? false,
    navbarTimezone: config?.NavbarTimezone ?? false,
    navbarOrder: config?.NavbarOrder ?? [],
    navbarMoreWidgets: config?.NavbarMoreWidgets ?? [],
    widgetPositions: config?.WidgetPositions ?? {},
    headerMenuAlign: config?.HeaderMenuAlign ?? "start"
  } satisfies Configure;
}

/** 侧栏细化项：折叠态与双列宽度 / 隐藏 / 固定按钮 / 额外折叠 */
function sidebarDetailDefaults(config: PlatformConfigs) {
  return {
    sidebarCollapseWidth: config?.SidebarCollapseWidth ?? 60,
    sidebarMixedWidth: config?.SidebarMixedWidth ?? 0,
    sidebarHidden: config?.SidebarHidden ?? false,
    sidebarFixedButton: config?.SidebarFixedButton ?? false,
    sidebarExtraCollapse: config?.SidebarExtraCollapse ?? false
  } satisfies Configure;
}

/** 页签交互与显示：中键关闭 / 滚轮切换 / 图标 / 刷新 / 更多 / 最大化 / 高度 / 缓存 / 访问历史 */
function tagsDefaults(config: PlatformConfigs) {
  return {
    tagsMiddleClickClose: config?.TagsMiddleClickClose ?? true,
    tagsWheelSwitch: config?.TagsWheelSwitch ?? true,
    tagsShowIcon: config?.TagsShowIcon ?? true,
    tagsShowRefresh: config?.TagsShowRefresh ?? true,
    tagsShowMore: config?.TagsShowMore ?? true,
    tagsShowMaximize: config?.TagsShowMaximize ?? false,
    tagsHeight: config?.TagsHeight ?? 38,
    tagsKeepAlive: config?.TagsKeepAlive ?? true,
    tagsVisitHistory: config?.TagsVisitHistory ?? true
  } satisfies Configure;
}

/** 通用项：动态标题 / 偏好面板 / 页面过渡 / 快捷键 */
function generalDefaults(config: PlatformConfigs) {
  return {
    dynamicTitle: config?.DynamicTitle ?? true,
    enablePreferences: config?.EnablePreferences ?? true,
    preferencesPosition: config?.PreferencesPosition ?? "header",
    preferencesStickyNav: config?.PreferencesStickyNav ?? true,
    enableCopyPreferences: config?.EnableCopyPreferences ?? true,
    pageTransition: config?.PageTransition ?? "fade-transform",
    transitionProgress: config?.TransitionProgress ?? true,
    transitionLoading: config?.TransitionLoading ?? false,
    shortcutSearch: config?.ShortcutSearch ?? true,
    shortcutLock: config?.ShortcutLock ?? true,
    shortcutSidebar: config?.ShortcutSidebar ?? true,
    shortcutEnable: config?.ShortcutEnable ?? true,
    shortcutLockKeys: config?.ShortcutLockKeys ?? "alt+l",
    shortcutSidebarKeys: config?.ShortcutSidebarKeys ?? "alt+s",
    shortcutSearchKeys: config?.ShortcutSearchKeys ?? "mod+k",
    shortcutPreferencesKeys: config?.ShortcutPreferencesKeys ?? "mod+,",
    shortcutLogoutKeys: config?.ShortcutLogoutKeys ?? ""
  } satisfies Configure;
}

/**
 * 按登记顺序分段构建后合并：键顺序与逐字段登记时一致。`configure` 的字段全部可选，
 * 仅凭返回类型查不出漏项——这里以「逐键必填」的局部类型做合并校验，任一分组漏掉
 * 字段即编译报错；各分组用 `satisfies` 约束键名，写错键同样报错。
 *
 * `includeTitle`：注入链路（`utils/responsive.ts` 的首屏缺省）包含站点标题；布局初始化
 * 链路剔除（品牌区自行回落 platform-config 的 Title，不把空串写进本地存储）。
 */
export function buildConfigureDefaults(
  config: PlatformConfigs,
  options: { includeTitle?: boolean } = {}
): ResponsiveStorage["configure"] {
  const full: Required<Configure> = {
    ...siteDefaults(config),
    ...appearanceDefaults(config),
    ...frameDefaults(config),
    ...sidebarDetailDefaults(config),
    ...tagsDefaults(config),
    ...generalDefaults(config)
  };
  if (options.includeTitle) return full;
  // 剔除 title 且保持其余键顺序不变（布局初始化链路的既有口径）
  const { title: _title, ...withoutTitle } = full;
  return withoutTitle;
}
