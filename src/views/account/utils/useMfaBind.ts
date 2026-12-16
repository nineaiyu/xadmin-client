import { ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { otpConfirmApi, otpStartApi, type OtpStartResult } from "@/api/mfa";

type TFunction = ReturnType<typeof useI18n>["t"];

interface MfaBindOptions {
  t: TFunction;
  /** 确认成功后的状态回刷（绑定态与恢复码剩余数量一并重载） */
  reloadStatus: () => void;
  /** 确认成功的响应携带一次性恢复码明文，交回面板弹层展示 */
  showRecoveryCodes: (codes: string[]) => void;
}

/**
 * OTP 扫码绑定流程：发起绑定取密钥与 otpauth URI → 输码确认。
 * 确认成功后后端自动开启登录二次验证并回传恢复码明文。
 */
export function useMfaBind({
  t,
  reloadStatus,
  showRecoveryCodes
}: MfaBindOptions) {
  /** 绑定流程中：非空显示二维码确认步骤 */
  const bindInfo = ref<OtpStartResult["data"] | null>(null);
  const bindLoading = ref(false);
  const code = ref("");

  const handleStartBind = () => {
    bindLoading.value = true;
    otpStartApi()
      .then(res => {
        if (isSuccess(res)) {
          bindInfo.value = res.data;
        } else {
          message(res.detail, { type: "warning" });
        }
      })
      .finally(() => (bindLoading.value = false));
  };

  const handleConfirmBind = () => {
    if (!code.value) {
      message(t("mfa.codeRequired"), { type: "warning" });
      return;
    }
    bindLoading.value = true;
    otpConfirmApi({ code: code.value })
      .then(res => {
        if (isSuccess(res)) {
          message(res.detail || t("mfa.bindSuccess"), { type: "success" });
          bindInfo.value = null;
          code.value = "";
          reloadStatus();
          if (res.data?.recovery_codes?.length) {
            showRecoveryCodes(res.data.recovery_codes);
          }
        } else {
          message(res.detail, { type: "warning" });
        }
      })
      .finally(() => (bindLoading.value = false));
  };

  return { bindInfo, bindLoading, code, handleStartBind, handleConfirmBind };
}
