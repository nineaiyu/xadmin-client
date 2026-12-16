import { computed, reactive } from "vue";
import { useRouter } from "vue-router";
import { useGlobal } from "@pureadmin/utils";
import { useNav } from "@/layout/hooks/useNav";
import { resolveHeaderMode } from "@/layout/hooks/layoutModes";
import { useConfigureStorage } from "../hooks/useConfigureStorage";
import { useAppearanceSettings } from "./useAppearanceSettings";
import { usePreferenceSettings } from "./usePreferenceSettings";
import { useUpdateCheck } from "./useUpdateCheck";

/**
 * 设置面板「通用」页签的接线：常规开关（站点标题 / 顶栏自动隐藏 / 内容区紧凑 /
 * 动态标题）在此处理，站点与界面呈现见 useAppearanceSettings.ts，偏好入口与开关见
 * usePreferenceSettings.ts，检查更新见 useUpdateCheck.ts，快捷键见 SettingShortcut.vue。
 *
 * 每个变更函数都直接写 `$storage.configure`（实时生效，不依赖保存按钮）；
 * `localVersion` 为本地构建版本，用于手动「检查更新」时与部署端比对。
 */
export function useGeneralSettings(localVersion: string) {
  const { t, changeTitle } = useNav();
  const router = useRouter();
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();

  const settings = reactive({
    title: $storage.configure.title ?? "",
    headerAutoHide: $storage.configure.headerAutoHide ?? false,
    compactMode: $storage.configure.compactMode ?? false,
    dynamicTitle: $storage.configure.dynamicTitle ?? true
  });

  /** 站点标题：品牌区随响应式 title 自动更新；标签页标题只在路由切换时重算，
   *  这里主动刷新一次。留空提交时回落 platform-config 的 Title（见 utils/preferences）。 */
  const titleChange = () => {
    storageConfigureChange("title", settings.title.trim());
    changeTitle(router.currentRoute.value.meta);
  };

  /** 固定顶栏：非固定头布局下没有可隐藏的固定头部，自动隐藏开关须禁用 */
  const headerFixed = computed(() => $storage?.configure?.headerFixed ?? true);

  /** 顶栏自动隐藏：实时生效（useHeaderAutoHide 读同一存储项）；
   *  与「布局」页签的顶栏模式四态同源——同时镜像 `headerMode`，两个入口不互相覆盖 */
  const headerAutoHideChange = () => {
    const enabled = settings.headerAutoHide ?? false;
    storageConfigureChange("headerAutoHide", enabled);
    const current = resolveHeaderMode(
      $storage?.configure?.headerMode,
      $storage?.configure?.headerFixed ?? true,
      false
    );
    storageConfigureChange(
      "headerMode",
      enabled
        ? // 已选 auto-scroll 时保持四态语义，不被通用开关降级成 auto
          current === "auto-scroll"
          ? "auto-scroll"
          : "auto"
        : current === "static"
          ? "static"
          : "fixed"
    );
  };

  /** 内容区紧凑模式：实时生效（lay-content 读同一存储项） */
  const compactModeChange = () => {
    storageConfigureChange("compactMode", settings.compactMode ?? false);
  };

  /** 动态标题：路由切换时是否改写 document.title */
  const dynamicTitleChange = () => {
    storageConfigureChange("dynamicTitle", settings.dynamicTitle ?? true);
  };

  const appearance = useAppearanceSettings();
  const preferences = usePreferenceSettings();
  const updateCheck = useUpdateCheck(localVersion);

  return {
    t,
    settings,
    titleChange,
    headerFixed,
    headerAutoHideChange,
    compactModeChange,
    dynamicTitleChange,
    ...appearance,
    ...preferences,
    ...updateCheck
  };
}
