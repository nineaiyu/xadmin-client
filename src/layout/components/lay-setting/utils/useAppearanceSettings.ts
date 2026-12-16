import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useGlobal } from "@pureadmin/utils";
import { resolveTimezoneOptions } from "@/layout/hooks/timezoneOptions";
import { useTranslationLang } from "@/layout/hooks/useTranslationLang";
import { LOCALE_OPTIONS } from "@/constants/localeOptions";
import { useConfigureStorage } from "../hooks/useConfigureStorage";
import { useSiteWideEdit } from "../hooks/useSiteWideEdit";
import type { PrefChoiceOption } from "../components/prefTypes";

/**
 * 设置面板「通用」的站点与界面呈现类项：界面语言、时区、界面密度、登录页布局，
 * 以及站点级行的只读提示（非超管只读，见 useSiteWideEdit.ts）。
 *
 * 开关类（站点标题 / 顶栏自动隐藏 / 内容区紧凑 / 动态标题）见 useGeneralSettings.ts，
 * 偏好入口与开关见 usePreferenceSettings.ts。
 */
export function useAppearanceSettings() {
  const { t } = useI18n();
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();
  const { siteWideEditable } = useSiteWideEdit();
  const { locale, translationCh, translationEn } = useTranslationLang();

  /** 界面语言（复用顶栏语言切换链路：本地存储 + 站点配置自动保存） */
  const language = computed<string>({
    get: () => locale.value,
    set: value => {
      if (value === "en") {
        void translationEn();
        return;
      }
      translationCh();
    }
  });

  const languageOptions = LOCALE_OPTIONS;

  /** 时区（顶栏时区组件与时钟展示消费同一存储项；空串 = 跟随浏览器） */
  const timezone = computed<string>({
    get: () => String($storage?.configure?.timezone ?? ""),
    set: value => storageConfigureChange("timezone", value)
  });
  const timezoneOptions = computed(() => resolveTimezoneOptions());

  /** 界面密度（default / small）：全局注入 EP 组件 size；表格侧未手动切换的页面跟随 */
  const uiSize = computed<string>({
    get: () => ($storage?.configure?.uiSize === "small" ? "small" : "default"),
    set: value => storageConfigureChange("uiSize", value)
  });
  const uiSizeOptions = computed<PrefChoiceOption[]>(() => [
    { value: "default", label: t("layout.uiSizeDefault") },
    { value: "small", label: t("layout.uiSizeCompact") }
  ]);

  /** 认证页（登录）外壳形态：插画左 / 居中（不显示插画）/ 插画右 */
  const authPageLayout = computed<string>({
    get: () => $storage?.configure?.authPageLayout ?? "panel-left",
    set: value => storageConfigureChange("authPageLayout", value)
  });
  const authPageLayoutOptions = computed<PrefChoiceOption[]>(() => [
    { value: "panel-left", label: t("layout.authPanelLeft") },
    { value: "panel-center", label: t("layout.authPanelCenter") },
    { value: "panel-right", label: t("layout.authPanelRight") }
  ]);

  /** 站点级行提示：只读时替换为「仅管理员可修改」，解释为何控件不可用 */
  const siteWideTip = (tipKey: string) =>
    siteWideEditable.value ? t(tipKey) : t("layout.siteWideAdminOnly");

  return {
    siteWideEditable,
    language,
    languageOptions,
    timezone,
    timezoneOptions,
    uiSize,
    uiSizeOptions,
    authPageLayout,
    authPageLayoutOptions,
    siteWideTip
  };
}
