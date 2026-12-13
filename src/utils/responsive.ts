// 响应式storage
import type { App } from "vue";
import Storage from "responsive-storage";
import { routerArrays } from "@/layout/types";
import { responsiveStorageNameSpace } from "@/config";
import {
  buildConfigureDefaults,
  buildLayoutDefaults,
  buildLocaleDefaults
} from "@/layout/hooks/layoutPreferences";

/**
 * 界面偏好注入：语言 / 布局 / 界面显示三段的缺省值全部来自
 * `store/modules/siteConfigFields` 的偏好注册表（与布局初始化同源），
 * 新增偏好只需在注册表登记一次。
 */
export const injectResponsiveStorage = (app: App, config: PlatformConfigs) => {
  const nameSpace = responsiveStorageNameSpace();
  const configObj = Object.assign(
    {
      locale: buildLocaleDefaults(config),
      layout: buildLayoutDefaults(config),
      // 注入链路包含站点标题（布局初始化链路剔除，避免空串写入本地存储）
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
