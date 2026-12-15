<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";

import OverlayDialog from "@/components/overlay/OverlayDialog.vue";
import { dialogSize } from "@/components/overlay/size";
import type { CaptchaScene, CaptchaType } from "@/api/auth";
import type { CaptchaDisplay } from "./types";
import ReCaptchaBody from "./ReCaptchaBody.vue";
import { useSuccessFinish } from "@/hooks/useSuccessFinish";
import { useChallengeSession } from "./useChallengeSession";
import { useCaptchaChallenge } from "./useCaptchaChallenge";
import { useCaptchaDisplay } from "./useCaptchaDisplay";
import { useCaptchaSubmit } from "./useCaptchaSubmit";

defineOptions({ name: "ReCaptchaChallenge" });

const props = withDefaults(
  defineProps<{
    scene: CaptchaScene;
    action?: string;
    /** 账号维度风险信号（仅登录场景传入；服务端只存哈希，不落明文） */
    account?: string;
    types?: CaptchaType[];
    title?: string;
    /** 展示方式：弹窗 / 内联 / 浮层 / 绑定到指定容器（bind 由调用方 ref.open() 打开） */
    display?: CaptchaDisplay;
    /**
     * bind 模式的目标容器：CSS 选择器或 DOM 元素。
     * 不传时回退为在当前组件位置内联渲染，保证调用方不会拿到一个不可见的挑战。
     */
    target?: string | HTMLElement;
    /** @deprecated 兼容旧调用：等价 display="inline" */
    inline?: boolean;
    imageFallback?: boolean;
  }>(),
  {
    action: "",
    account: "",
    types: () => [],
    title: "",
    display: undefined,
    target: "",
    inline: false,
    imageFallback: false
  }
);

const emit = defineEmits<{
  success: [ticket: string];
}>();

const { t } = useI18n();
const honeyPot = ref("");

/** 展示态（弹窗 / 内联 / 浮层 / 绑定）与打开关闭切换，实现见 useCaptchaDisplay */
const {
  renderMode,
  visible,
  inlineActive,
  floatActive,
  boundActive,
  bindTarget,
  dialogRef,
  activate,
  isActive,
  hideAll
} = useCaptchaDisplay({
  display: () => props.display,
  inline: () => props.inline,
  target: () => props.target
});

/** 挑战获取与题目状态，实现见 useCaptchaChallenge */
const {
  loading,
  challenge,
  error,
  success,
  shake,
  errorDetail,
  reloadType,
  triggerShake,
  loadChallenge,
  resetState
} = useCaptchaChallenge({
  scene: () => props.scene,
  action: () => props.action,
  account: () => props.account,
  types: () => props.types,
  honeyPot,
  loadFailed: () => t("captchaChallenge.loadFailed")
});

const session = useChallengeSession({
  deactivate,
  onSuccess: ticket => emit("success", ticket),
  onOpen: () => {
    // 新会话重置 honeypot：浏览器自动填充过一次后不能污染后续所有挑战
    honeyPot.value = "";
    activate();
    void loadChallenge();
  }
});

/** 模板关闭入口（ESC / 关闭按钮）：与 defineExpose.close 共用同一取消语义 */
const cancel = session.cancel;

const { schedule: scheduleSuccess, clear: clearSuccessTimer } =
  useSuccessFinish(session.finish);

function deactivate() {
  clearSuccessTimer();
  hideAll();
}

/** 答题提交 / 失败换题 / PoW 求解，实现见 useCaptchaSubmit */
const { submitting, powSolving, onSubmit, onPowSolve } = useCaptchaSubmit({
  challenge,
  context: () => ({
    scene: props.scene,
    action: props.action,
    account: props.account
  }),
  honeyPot,
  success,
  error,
  reloadType,
  loadChallenge,
  isActive,
  triggerShake,
  errorDetail,
  // 成功态保活 ≥1s：读屏 aria-live 需要可感知的播报窗口
  onPassed: ticket => scheduleSuccess(ticket),
  texts: () => ({
    verifyFailed: t("captchaChallenge.verifyFailed"),
    signFailed: t("captchaChallenge.signFailed"),
    powFailed: t("captchaChallenge.powFailed")
  })
});

const bodyBindings = computed(() => ({
  challenge: challenge.value,
  loading: loading.value,
  submitting: submitting.value || powSolving.value,
  error: error.value,
  success: success.value,
  imageFallback: props.imageFallback,
  shake: shake.value
}));

/** 打开挑战并等待 ticket；重复调用返回同一个进行中的 Promise */
function open(): Promise<string> {
  if (session.hasPending()) activate();
  return session.open();
}

function refresh() {
  if (!loading.value && !submitting.value && !success.value) {
    void loadChallenge(reloadType());
  }
}

/** 无障碍回退：不再切换模式，直接向服务端请求图片题型（同一 ticket 流程） */
function useImageFallback() {
  if (loading.value || submitting.value || success.value) return;
  void loadChallenge("image");
}

function reset() {
  deactivate();
  resetState();
  if (session.hasPending()) session.cancel();
}

defineExpose({ open, reset, refresh, close: session.cancel });
</script>

<template>
  <div class="re-captcha-challenge">
    <input
      v-model="honeyPot"
      class="re-captcha-challenge__hp"
      tabindex="-1"
      autocomplete="off"
      aria-hidden="true"
    />
    <Teleport v-if="renderMode === 'bind' && bindTarget" :to="bindTarget">
      <div
        v-if="boundActive"
        ref="dialogRef"
        class="re-captcha-challenge__bound"
        role="dialog"
        tabindex="-1"
        :aria-label="title || t('captchaChallenge.title')"
        data-testid="captcha-bound"
        @keydown.esc="cancel"
      >
        <button
          class="re-captcha-challenge__close"
          type="button"
          :aria-label="t('captchaChallenge.close')"
          @click="cancel"
        >
          ×
        </button>
        <ReCaptchaBody
          v-bind="bodyBindings"
          @submit="onSubmit"
          @refresh="refresh"
          @fallback="useImageFallback"
          @solve="onPowSolve"
        />
      </div>
    </Teleport>
    <div
      v-else-if="renderMode === 'bind' && boundActive"
      ref="dialogRef"
      class="re-captcha-challenge__bound"
      role="dialog"
      tabindex="-1"
      :aria-label="title || t('captchaChallenge.title')"
      data-testid="captcha-bound"
      @keydown.esc="cancel"
    >
      <button
        class="re-captcha-challenge__close"
        type="button"
        :aria-label="t('captchaChallenge.close')"
        @click="cancel"
      >
        ×
      </button>
      <ReCaptchaBody
        v-bind="bodyBindings"
        @submit="onSubmit"
        @refresh="refresh"
        @fallback="useImageFallback"
        @solve="onPowSolve"
      />
    </div>
    <ReCaptchaBody
      v-else-if="renderMode === 'inline' && inlineActive"
      class="re-captcha-challenge__inline"
      v-bind="bodyBindings"
      @submit="onSubmit"
      @refresh="refresh"
      @fallback="useImageFallback"
      @solve="onPowSolve"
    />
    <div
      v-else-if="renderMode === 'float' && floatActive"
      ref="dialogRef"
      class="re-captcha-challenge__float"
      role="dialog"
      tabindex="-1"
      :aria-label="title || t('captchaChallenge.title')"
      data-testid="captcha-float"
      @keydown.esc="cancel"
    >
      <button
        class="re-captcha-challenge__close"
        type="button"
        :aria-label="t('captchaChallenge.close')"
        @click="cancel"
      >
        ×
      </button>
      <ReCaptchaBody
        v-bind="bodyBindings"
        @submit="onSubmit"
        @refresh="refresh"
        @fallback="useImageFallback"
        @solve="onPowSolve"
      />
    </div>
    <OverlayDialog
      v-else-if="renderMode === 'popup'"
      v-model="visible"
      :title="title || t('captchaChallenge.title')"
      :width="dialogSize('sm')"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
      @close="cancel"
    >
      <ReCaptchaBody
        v-bind="bodyBindings"
        @submit="onSubmit"
        @refresh="refresh"
        @fallback="useImageFallback"
        @solve="onPowSolve"
      />
    </OverlayDialog>
  </div>
</template>

<style lang="scss" scoped>
.re-captcha-challenge__hp {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}

.re-captcha-challenge__bound {
  position: relative;
  width: 100%;
  padding: var(--space-3);
  background: var(--el-bg-color);
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-sm);
}

.re-captcha-challenge__inline {
  padding: var(--space-3);
  background: var(--el-bg-color);
  border: 1px solid hsl(var(--border));
  border-radius: var(--radius-sm);
}

.re-captcha-challenge__float {
  position: fixed;
  right: var(--space-4);
  bottom: var(--space-4);
  z-index: var(--z-index-popper, 2000);
  width: 360px;
  max-width: calc(100vw - var(--space-6));
  padding: var(--space-3);
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-md);
  box-shadow: var(--el-box-shadow);
}

.re-captcha-challenge__close {
  position: absolute;
  top: var(--space-1);
  right: var(--space-2);
  z-index: 1;
  font-size: var(--el-font-size-large);
  line-height: var(--line-height-none);
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: 0;
}
</style>
