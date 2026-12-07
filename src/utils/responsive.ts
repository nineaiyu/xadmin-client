// 响应式storage
import type { App } from "vue";
import Storage from "responsive-storage";
import { routerArrays } from "@/layout/types";
import { responsiveStorageNameSpace } from "@/config";
import { DEFAULT_EP_THEME_COLOR } from "@/utils/themeConstants";

/**
 * 界面偏好（`configure` 命名空间）的注入缺省复用布局初始化同一张表
 * （`buildConfigureDefaults`，含站点标题）；新增键只需在该表登记一次。
 *
 * 项目配置-界面显示：新增键必须同步登记（platform-config.json、layoutPreferences.ts、
 * siteConfig 读/写、后端 WEB_SITE_CONFIG 种子 + 类型）。
 */
import { buildConfigureDefaults } from "@/layout/hooks/layoutPreferences";

export const injectResponsiveStorage = (app: App, config: PlatformConfigs) => {
  const nameSpace = responsiveStorageNameSpace();
  const configObj = Object.assign(
    {
      // 国际化 默认中文zh
      locale: {
        locale: config.Locale ?? "zh"
      },
      // layout模式以及主题
      layout: {
        layout: config.Layout ?? "vertical",
        theme: config.Theme ?? "light",
        darkMode: config.DarkMode ?? false,
        sidebarStatus: config.SidebarStatus ?? true,
        epThemeColor: config.EpThemeColor ?? DEFAULT_EP_THEME_COLOR,
        // 主题色（手点主题色，预设名或 custom）：与 theme（导航皮肤）分离持久化，
        // 缺省回落 Theme，保证历史数据与未改动状态取值不变
        themeColor: config.ThemeColor ?? config.Theme ?? "light",
        themeMode: config.ThemeMode ?? "light" // 整体风格（浅色：light、深色：dark、自动：system）
      },
      // 项目配置-界面显示：新增键必须同步登记（platform-config.json、layoutPreferences.ts、
      // siteConfig 读/写、后端 WEB_SITE_CONFIG 种子 + 类型）；注入链路含站点标题
      configure: buildConfigureDefaults(config, { includeTitle: true })
    },
    config.MultiTagsCache
      ? {
          // 默认显示顶级菜单tag
          tags: Storage.getData("tags", nameSpace) ?? routerArrays
        }
      : {}
  );

  app.use(Storage, { nameSpace, memory: configObj });
};
