import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { routerArrays } from "../types";
import { useGlobal } from "@pureadmin/utils";
import { useMultiTagsStore } from "@/store/modules/multiTags";
import { applyPreferenceAttributes } from "./usePreferenceAttributes";
import {
  buildConfigureDefaults,
  buildLayoutDefaults,
  buildLocaleDefaults
} from "./layoutPreferences";

export function useLayout() {
  const { $storage, $config } = useGlobal<GlobalPropertiesApi>();

  const initStorage = () => {
    /** 路由 */
    if (
      useMultiTagsStore().multiTagsCache &&
      (!$storage.tags || $storage.tags.length === 0)
    ) {
      $storage.tags = routerArrays;
    }
    /** 国际化 */
    if (!$storage.locale) {
      $storage.locale = buildLocaleDefaults($config);
      useI18n().locale.value = $storage.locale.locale ?? "zh";
    }
    /** 导航 */
    if (!$storage.layout) {
      $storage.layout = buildLayoutDefaults($config);
    }
    /** 界面显示与交互偏好（缺省值构建见 layoutPreferences.ts，来源偏好注册表） */
    if (!$storage.configure) {
      $storage.configure = buildConfigureDefaults($config);
    }
    /** 圆角 / 字号档位落到 <html> 属性（登录页等无布局页面同样生效） */
    applyPreferenceAttributes($storage.configure);
  };

  /** 清空缓存后从platform-config.json读取默认配置并赋值到storage中 */
  const layout = computed((): string => {
    return $storage?.layout?.layout ?? "vertical";
  });

  const layoutTheme = computed(() => {
    return $storage.layout;
  });

  return {
    layout,
    layoutTheme,
    initStorage
  };
}
