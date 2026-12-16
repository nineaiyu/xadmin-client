import { ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { otpOpenApi, otpTestApi } from "@/api/mfa";

type TFunction = ReturnType<typeof useI18n>["t"];

interface MfaToggleOptions {
  t: TFunction;
  /** 重新开启成功后的状态回刷 */
  reloadStatus: () => void;
}

/**
 * 已绑定态的开关与自检：动态码自检不改变任何状态，重新开启则恢复登录二次验证。
 * 关闭开关后密钥保留，重新开启只需校验一次动态码即可，无需重新扫码。
 */
export function useMfaToggle({ t, reloadStatus }: MfaToggleOptions) {
  /** 已绑定状态下的动态码输入：校验自检（两种状态）与重新开启（关闭状态）共用 */
  const verifyCode = ref("");
  const openLoading = ref(false);
  const testLoading = ref(false);

  const handleOpen = () => {
    if (!verifyCode.value) {
      message(t("mfa.codeRequired"), { type: "warning" });
      return;
    }
    openLoading.value = true;
    otpOpenApi({ code: verifyCode.value })
      .then(res => {
        if (isSuccess(res)) {
          message(res.detail || t("mfa.otpEnabled"), { type: "success" });
          verifyCode.value = "";
          reloadStatus();
        } else {
          message(res.detail, { type: "warning" });
        }
      })
      .finally(() => (openLoading.value = false));
  };

  const handleTest = () => {
    if (!verifyCode.value) {
      message(t("mfa.codeRequired"), { type: "warning" });
      return;
    }
    testLoading.value = true;
    otpTestApi({ code: verifyCode.value })
      .then(res => {
        if (isSuccess(res)) {
          message(res.detail || t("mfa.testSuccess"), { type: "success" });
        } else {
          message(res.detail, { type: "warning" });
        }
      })
      .finally(() => (testLoading.value = false));
  };

  return { verifyCode, openLoading, testLoading, handleOpen, handleTest };
}
