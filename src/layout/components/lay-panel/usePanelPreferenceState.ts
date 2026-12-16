import { useGlobal } from "@pureadmin/utils";
import { computed } from "vue";
import { useSiteConfigStoreHook } from "@/store/modules/siteConfig";
import { buildPreferenceDiff, hasPreferenceDiff } from "@/utils/preferenceDiff";
import { useConfigureStorage } from "../lay-setting/hooks/useConfigureStorage";

/**
 * 面板头/底依赖的偏好派生状态（自 index.vue 抽出，行数门禁）：
 * 页签导航吸顶（头部 Pin 切换）、「复制偏好」按钮显隐、以及「撤销本次调整」
 * 的脏标记。
 */
export function usePanelPreferenceState() {
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();
  const siteConfig = useSiteConfigStoreHook();

  /** 面板页签导航吸顶（面板头部 Pin 切换） */
  const stickyNav = computed({
    get: () => $storage?.configure?.preferencesStickyNav ?? true,
    set: value => storageConfigureChange("preferencesStickyNav", value)
  });

  /** 「复制偏好」按钮显隐 */
  const copyPreferencesEnabled = computed(
    () => $storage?.configure?.enableCopyPreferences ?? true
  );

  /**
   * 偏好差异（「撤销本次调整」脏标记）：当前值与同步基线比对，
   * 无差异时按钮禁用，有差异时可用并显示标记。
   */
  const preferenceDirty = computed(() =>
    hasPreferenceDiff(
      buildPreferenceDiff(
        {
          locale: $storage?.locale,
          layout: $storage?.layout,
          configure: $storage?.configure
        },
        siteConfig.preferenceBaseline
      )
    )
  );

  return { stickyNav, copyPreferencesEnabled, preferenceDirty };
}
