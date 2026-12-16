import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import { checkRemoteVersion } from "@/utils/versionCheck";
import {
  checkUpdatesEnabled,
  setCheckUpdatesEnabled
} from "@/utils/autoUpdate";
import { emitter } from "@/utils/mitt";

/**
 * 检查更新（设置面板「通用」→「关于」区）：自动检查更新的本地偏好 + 手动检查一次。
 *
 * 后台轮询部署端 `version.json` 由 version-rocket 承担（App.vue），本文件只负责
 * 开关状态与全局事件；手动检查直接拉取远端版本与本地版本比对，结论用面板文案提示。
 */
export function useUpdateCheck(localVersion: string) {
  const { t } = useI18n();

  /** 自动检查更新（本地偏好）：切换后经全局事件实时启停（App.vue） */
  const autoCheckUpdates = ref(checkUpdatesEnabled());
  function onAutoCheckUpdatesChange(value: string | number | boolean) {
    const enabled = Boolean(value);
    autoCheckUpdates.value = enabled;
    setCheckUpdatesEnabled(enabled);
    emitter.emit("checkUpdatesChange", enabled);
  }

  /** 检查更新：拉取部署端 version.json 与本地版本比对（自动轮询由 version-rocket 承担） */
  const checking = ref(false);
  async function checkUpdate() {
    if (checking.value) return;
    checking.value = true;
    try {
      const { version: remote, outdated } =
        await checkRemoteVersion(localVersion);
      if (outdated) {
        message(t("layout.checkUpdateFound", { version: remote }), {
          type: "warning",
          duration: 5000
        });
      } else {
        message(t("layout.checkUpdateLatest"), { type: "success" });
      }
    } catch {
      message(t("layout.checkUpdateFailed"), { type: "error" });
    } finally {
      checking.value = false;
    }
  }

  return { autoCheckUpdates, onAutoCheckUpdatesChange, checking, checkUpdate };
}
