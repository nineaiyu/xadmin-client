import { ref } from "vue";
import type { Ref } from "vue";
import { isSuccess } from "@/api/types";
import { captchaVerifyApi } from "@/api/auth";
import type {
  CaptchaChallengeData,
  CaptchaScene,
  CaptchaType
} from "@/api/auth";
import { solvePow } from "@/utils/captchaSignal/pow";
import type { CaptchaSubmitPayload } from "./types";
import { buildVerifyBody } from "./verifyPayload";
import { VerifySignError } from "./verifySign";

export interface CaptchaSubmitOptions {
  challenge: Ref<CaptchaChallengeData | null>;
  /** 提交上下文字段（场景 / 意图动作 / 账号风险信号） */
  context: () => {
    scene: CaptchaScene;
    action: string;
    account: string;
  };
  honeyPot: Ref<string>;
  success: Ref<boolean>;
  error: Ref<string>;
  /** 失败后换题沿用的题型（pow 不回传，见 useCaptchaChallenge） */
  reloadType: () => CaptchaType | undefined;
  loadChallenge: (
    type?: CaptchaType,
    options?: { keepError?: boolean }
  ) => Promise<void>;
  isActive: () => boolean;
  triggerShake: () => void;
  errorDetail: (value: unknown) => string;
  onPassed: (ticket: string) => void;
  texts: () => { verifyFailed: string; signFailed: string; powFailed: string };
}

/** 答题提交：载荷加签、一次性校验、失败换题与重试，以及 PoW 求解（获取见 useCaptchaChallenge） */
export function useCaptchaSubmit(options: CaptchaSubmitOptions) {
  const submitting = ref(false);
  const powSolving = ref(false);

  async function buildPayload(payload: CaptchaSubmitPayload) {
    if (!options.challenge.value) return {};
    return buildVerifyBody({
      challenge: options.challenge.value,
      ...options.context(),
      payload,
      honeyPot: options.honeyPot.value
    });
  }

  async function onSubmit(payload: CaptchaSubmitPayload) {
    // 已通过后不再发第二次 verify（服务端挑战通常一次/限次，会抖出失败）
    const blocked =
      !options.challenge.value || submitting.value || options.success.value;
    if (blocked) return;
    submitting.value = true;
    options.error.value = "";
    try {
      const res = await captchaVerifyApi(await buildPayload(payload));
      if (!isSuccess(res)) {
        options.error.value = res.detail || options.texts().verifyFailed;
        await options.loadChallenge(options.reloadType());
        return;
      }
      if (res.data.passed && res.data.ticket) {
        options.success.value = true;
        options.onPassed(res.data.ticket);
        return;
      }
      // 失败响应不携带剩余次数（防探测）：给出可读文案并换题，保持可重试
      options.error.value = options.texts().verifyFailed;
      options.triggerShake();
      await options.loadChallenge(options.reloadType(), { keepError: true });
    } catch (err) {
      if (err instanceof VerifySignError) {
        // 加签失败不提交未签请求，给用户明确可重试的提示
        options.error.value = options.texts().signFailed;
        options.triggerShake();
        return;
      }
      // HTTP 400（无效 / 耗尽）已由 http 层提示；这里直接换题，避免留一张死题
      options.error.value = options.errorDetail(err);
      options.triggerShake();
      if (options.isActive()) {
        await options.loadChallenge(options.reloadType(), { keepError: true });
      }
    } finally {
      submitting.value = false;
    }
  }

  async function onPowSolve() {
    if (
      !options.challenge.value?.pow ||
      powSolving.value ||
      submitting.value ||
      options.success.value
    ) {
      return;
    }
    powSolving.value = true;
    options.error.value = "";
    try {
      const solution = await solvePow(options.challenge.value.pow);
      await onSubmit({ answer: solution, track: [] });
    } catch {
      options.error.value = options.texts().powFailed;
    } finally {
      powSolving.value = false;
    }
  }

  return { submitting, powSolving, onSubmit, onPowSolve };
}
