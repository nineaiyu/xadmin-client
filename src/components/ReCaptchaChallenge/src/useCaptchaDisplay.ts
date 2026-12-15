import { computed, nextTick, ref } from "vue";
import type { CaptchaDisplay } from "./types";

/**
 * 挑战的展示态与打开 / 关闭切换：弹窗（popup）/ 内联（inline）/ 浮层（float）/
 * 绑定到指定容器（bind）。浮层与绑定态没有遮罩与内置焦点管理，打开后把焦点
 * 移入对话框，Esc 可关闭。
 */
export function useCaptchaDisplay(options: {
  display: () => CaptchaDisplay | undefined;
  /** @deprecated 兼容旧调用：等价 display="inline" */
  inline: () => boolean;
  target: () => string | HTMLElement;
}) {
  const visible = ref(false);
  const inlineActive = ref(false);
  const floatActive = ref(false);
  const boundActive = ref(false);
  const bindTarget = ref<string | HTMLElement>("");
  const dialogRef = ref<HTMLElement>();

  const renderMode = computed<CaptchaDisplay>(
    () => options.display() || (options.inline() ? "inline" : "popup")
  );

  /** bind 模式目标解析：选择器取不到元素时回落组件内联渲染，避免拿到不可见挑战 */
  function resolveBindTarget() {
    const target = options.target();
    if (!target) {
      bindTarget.value = "";
      return;
    }
    if (typeof target !== "string") {
      bindTarget.value = target;
      return;
    }
    bindTarget.value =
      typeof document === "undefined"
        ? ""
        : document.querySelector<HTMLElement>(target) || "";
  }

  function activate() {
    if (renderMode.value === "inline") inlineActive.value = true;
    else if (renderMode.value === "float") floatActive.value = true;
    else if (renderMode.value === "bind") {
      resolveBindTarget();
      boundActive.value = true;
    } else visible.value = true;
    if (renderMode.value === "float" || renderMode.value === "bind") {
      void nextTick(() => dialogRef.value?.focus());
    }
  }

  function isActive() {
    return (
      visible.value ||
      inlineActive.value ||
      floatActive.value ||
      boundActive.value
    );
  }

  /** 关闭全部展示态（成功收口的延时清理由调用方负责） */
  function hideAll() {
    visible.value = false;
    inlineActive.value = false;
    floatActive.value = false;
    boundActive.value = false;
    bindTarget.value = "";
  }

  return {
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
  };
}
