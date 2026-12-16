import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useGlobal } from "@pureadmin/utils";
import { message } from "@/utils/message";
import { useConfirm } from "@/hooks/useConfirm";
import { useConfigureStorage } from "../hooks/useConfigureStorage";
import type { PrefChoiceOption } from "../components/prefTypes";

/**
 * 设置面板的「偏好入口」与偏好开关：入口总开关（关闭前二次确认并提示恢复路径）、
 * 入口位置五态、面板「复制偏好」按钮显隐。
 *
 * 自动检查更新与手动检查见 useUpdateCheck.ts；本站点标题 / 顶栏 / 紧凑 / 动态标题
 * 等常规开关见 useGeneralSettings.ts。
 */
export function usePreferenceSettings() {
  const { t } = useI18n();
  const { $storage } = useGlobal<GlobalPropertiesApi>();
  const { storageConfigureChange } = useConfigureStorage();
  const confirm = useConfirm();

  /** 设置入口总开关（关闭前二次确认并给出恢复路径） */
  const prefsEnabled = computed(
    () => $storage?.configure?.enablePreferences ?? true
  );

  /** 隐藏入口后的提示：显眼入口消失，但头像菜单与快捷键仍能找回面板 */
  function notifyEntryHidden() {
    message(t("layout.preferencesHiddenNotice"), {
      type: "info",
      duration: 5000
    });
  }

  async function onPrefsEnabledChange(value: string | number | boolean) {
    if (Boolean(value)) {
      storageConfigureChange("enablePreferences", true);
      return;
    }
    const ok = await confirm(t("layout.enablePreferencesOffConfirm"));
    if (!ok) return;
    storageConfigureChange("enablePreferences", false);
    notifyEntryHidden();
  }

  /** 入口位置（五态）：
   *  auto = 水平布局走悬浮球、其余走顶栏齿轮；none = 不显示显眼入口；user-dropdown = 收进头像菜单 */
  const preferencesPosition = computed<string>({
    get: () => $storage?.configure?.preferencesPosition ?? "header",
    set: value => {
      storageConfigureChange("preferencesPosition", value);
      if (value === "none") notifyEntryHidden();
    }
  });
  const preferencesPositionOptions = computed<PrefChoiceOption[]>(() => [
    { value: "auto", label: t("layout.preferencesPositionAuto") },
    { value: "header", label: t("layout.preferencesPositionHeader") },
    { value: "fixed", label: t("layout.preferencesPositionFixed") },
    {
      value: "user-dropdown",
      label: t("layout.preferencesPositionUserDropdown")
    },
    { value: "none", label: t("layout.preferencesPositionNone") }
  ]);

  /** 面板「复制偏好」按钮显隐 */
  const copyPreferencesEnabled = computed(
    () => $storage?.configure?.enableCopyPreferences ?? true
  );
  function onCopyPreferencesChange(value: string | number | boolean) {
    storageConfigureChange("enableCopyPreferences", Boolean(value));
  }

  return {
    prefsEnabled,
    onPrefsEnabledChange,
    preferencesPosition,
    preferencesPositionOptions,
    copyPreferencesEnabled,
    onCopyPreferencesChange
  };
}
