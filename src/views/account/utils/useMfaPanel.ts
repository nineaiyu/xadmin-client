import { onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { handleOperation } from "@/components/RePlusPage";
import {
  otpCloseApi,
  otpDisableApi,
  otpStatusApi,
  type OtpStatus
} from "@/api/mfa";
import { useMfaBind } from "./useMfaBind";
import { useMfaToggle } from "./useMfaToggle";
import { useRecoveryCodesDialog } from "./useRecoveryCodesDialog";

/**
 * 个人 MFA 面板接线：绑定状态加载 + 关闭开关 / 解绑。
 * 扫码绑定流程见 useMfaBind.ts，动态码自检与重新开启见 useMfaToggle.ts，
 * 恢复码数量与一次性明文档见 useRecoveryCodesDialog.ts。
 * 关闭与解绑都是敏感操作——未二次验证时后端返回 412，由 http 层全局验证弹窗
 * 接管后自动重发，故这里只挂 handleOperation 的成败回调。
 */
export function useMfaPanel() {
  const { t } = useI18n();

  const statusLoading = ref(true);
  const statusLoadFailed = ref(false);
  const status = ref<OtpStatus>({
    enabled: false,
    bound: false,
    phone: "",
    email: ""
  });

  const statusText = () => {
    if (status.value.enabled) return t("mfa.otpEnabled");
    return status.value.bound ? t("mfa.otpClosed") : t("mfa.otpDisabled");
  };

  const recovery = useRecoveryCodesDialog(t);

  const loadStatus = () => {
    statusLoading.value = true;
    statusLoadFailed.value = false;
    otpStatusApi()
      .then(res => {
        if (isSuccess(res)) {
          status.value = res.data;
          if (res.data.bound) recovery.loadRecoveryRemaining();
        } else {
          statusLoadFailed.value = true;
        }
      })
      .catch(() => {
        // 状态未知时不能落到「未绑定」：禁用绑定入口并给重试
        statusLoadFailed.value = true;
      })
      .finally(() => (statusLoading.value = false));
  };

  const bind = useMfaBind({
    t,
    reloadStatus: loadStatus,
    showRecoveryCodes: recovery.showRecoveryCodes
  });
  const toggle = useMfaToggle({ t, reloadStatus: loadStatus });

  /** 关闭开关：仅停用登录二次验证，密钥保留（重新开启无需重新扫码） */
  const handleClose = () => {
    handleOperation({
      t,
      apiReq: otpCloseApi(),
      success() {
        loadStatus();
      }
    });
  };

  /** 解绑：清除密钥（恢复码一并作废），重新开启需重新扫码 */
  const handleDisable = () => {
    handleOperation({
      t,
      apiReq: otpDisableApi(),
      success() {
        loadStatus();
      }
    });
  };

  onMounted(loadStatus);

  return {
    statusLoading,
    statusLoadFailed,
    status,
    statusText,
    loadStatus,
    handleClose,
    handleDisable,
    ...bind,
    ...toggle,
    ...recovery
  };
}
