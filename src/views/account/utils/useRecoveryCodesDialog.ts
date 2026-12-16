import { computed, ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { handleOperation } from "@/components/RePlusPage";
import { copyText } from "@/utils/clipboard";
import { recoveryCodesRegenerateApi, recoveryCodesStatusApi } from "@/api/mfa";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 恢复码：剩余数量查询、一次性明文弹层与重新生成。
 * 明文只在「绑定确认成功」与「重新生成成功」的响应里出现一次，其余情况只看剩余数量；
 * 重新生成属敏感操作（旧码整批作废），未二次验证时后端返回 412 由 http 层全局验证弹窗接管。
 */
export function useRecoveryCodesDialog(t: TFunction) {
  /** 剩余数量（null = 未加载） */
  const recoveryRemaining = ref<number | null>(null);
  const recoveryCodes = ref<string[]>([]);
  const recoveryDialogVisible = ref(false);
  const regenerateLoading = ref(false);

  const recoveryRemainText = computed(() =>
    recoveryRemaining.value === null ? "-" : String(recoveryRemaining.value)
  );

  /** 剩余数量属附加展示：拉取失败保持上次值（提示由 http 拦截器统一给） */
  const loadRecoveryRemaining = () => {
    recoveryCodesStatusApi()
      .then(res => {
        if (isSuccess(res)) {
          recoveryRemaining.value = res.data.remaining;
        }
      })
      .catch(() => undefined);
  };

  const showRecoveryCodes = (codes: string[]) => {
    recoveryCodes.value = codes;
    recoveryDialogVisible.value = true;
  };

  const handleRegenerate = () => {
    regenerateLoading.value = true;
    handleOperation({
      t,
      apiReq: recoveryCodesRegenerateApi(),
      success: res => {
        loadRecoveryRemaining();
        if (res?.data?.recovery_codes?.length) {
          showRecoveryCodes(res.data.recovery_codes);
        }
      },
      requestEnd() {
        regenerateLoading.value = false;
      }
    });
  };

  const handleCopyCodes = () => copyText(recoveryCodes.value.join("\n"));

  return {
    recoveryRemaining,
    recoveryCodes,
    recoveryDialogVisible,
    regenerateLoading,
    recoveryRemainText,
    loadRecoveryRemaining,
    showRecoveryCodes,
    handleRegenerate,
    handleCopyCodes
  };
}
