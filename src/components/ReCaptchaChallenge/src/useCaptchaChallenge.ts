import { ref, type Ref } from "vue";
import { isSuccess } from "@/api/types";
import { captchaChallengeApi } from "@/api/auth";
import type {
  CaptchaChallengeData,
  CaptchaScene,
  CaptchaType
} from "@/api/auth";
import { collectCaptchaEnv } from "@/utils/captchaSignal/env";

export interface CaptchaChallengeOptions {
  scene: () => CaptchaScene;
  action: () => string;
  account: () => string;
  /** 当前启用题型（显式回退的 image 不参与常规随机） */
  types: () => CaptchaType[];
  /** 蜜罐字段值（浏览器自动填充会污染后续挑战，由调用方在开新会话时清空） */
  honeyPot: Ref<string>;
  /** 拉题失败文案（与当前语言同步求值） */
  loadFailed: () => string;
}

/**
 * 挑战获取与题目状态：拉题（含题型选择 / 环境信号 / 蜜罐）、失败换题、
 * 答错抖动与状态复位。提交校验见 useCaptchaSubmit，展示态见 useCaptchaDisplay。
 */
export function useCaptchaChallenge(options: CaptchaChallengeOptions) {
  const loading = ref(false);
  const challenge = ref<CaptchaChallengeData | null>(null);
  const error = ref("");
  const success = ref(false);
  const shake = ref(false);

  function errorDetail(value: unknown): string {
    // http 层 reject 的是 AxiosError：业务 detail 在 response.data 里，不在 err 顶层
    const payload = (
      value as { response?: { data?: { detail?: unknown } } } | null
    )?.response?.data;
    const detail =
      payload?.detail ?? (value as { detail?: unknown } | null)?.detail;
    if (typeof detail === "string" && detail) return detail;
    if (Array.isArray(detail) && detail.length) return String(detail[0]);
    return options.loadFailed();
  }

  function reloadType(): CaptchaType | undefined {
    // pow 是决策下发的临时题型，不能作为下一次 challenge 的 type 参数
    return challenge.value?.type && challenge.value.type !== "pow"
      ? challenge.value.type
      : undefined;
  }

  /** 图片题型只作为显式回退，不参与常规随机；由用户点击「使用图片验证码」触发 */
  function pickType(): CaptchaType | undefined {
    const candidates = options.types().filter(type => type !== "image");
    if (!candidates.length) return undefined;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function triggerShake() {
    shake.value = true;
    setTimeout(() => {
      shake.value = false;
    }, 450);
  }

  async function loadChallenge(
    type?: CaptchaType,
    { keepError = false }: { keepError?: boolean } = {}
  ) {
    loading.value = true;
    // 答错后的换题要保留失败文案（否则用户只看到抖动 + 题目被换掉）
    if (!keepError) error.value = "";
    success.value = false;
    shake.value = false;
    challenge.value = null;
    try {
      const selected = type ?? pickType();
      const res = await captchaChallengeApi({
        scene: options.scene(),
        action: options.action(),
        account: options.account(),
        env: collectCaptchaEnv(),
        hp: options.honeyPot.value,
        ...(selected ? { type: selected } : {})
      });
      if (!isSuccess(res)) {
        error.value = res.detail || options.loadFailed();
        return;
      }
      challenge.value = res.data;
    } catch (err) {
      error.value = errorDetail(err);
    } finally {
      loading.value = false;
    }
  }

  /** 复位题目与文案（保留展示态，由调用方一并关闭） */
  function resetState() {
    challenge.value = null;
    error.value = "";
    success.value = false;
  }

  return {
    loading,
    challenge,
    error,
    success,
    shake,
    errorDetail,
    reloadType,
    pickType,
    triggerShake,
    loadChallenge,
    resetState
  };
}
