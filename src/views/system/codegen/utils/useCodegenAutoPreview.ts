import { onBeforeUnmount, ref, watch } from "vue";
import type { ComputedRef, Ref } from "vue";

/**
 * 实时预览：首次手动预览后，载荷签名变化 → 600ms 防抖静默刷新右侧产物。
 *
 * 定时器只保留一个；切到批量模式或组件卸载时清掉在途定时器，定时器回调内
 * 再判一次条件（窗口内切模式 / 关开关不再发请求）。
 */
export function useCodegenAutoPreview({
  mode,
  payloadSignature,
  hasPreviewed,
  runPreview
}: {
  mode: Ref<"single" | "batch">;
  payloadSignature: ComputedRef<string>;
  hasPreviewed: Ref<boolean>;
  runPreview: () => Promise<void>;
}) {
  const autoPreview = ref(true);
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  watch(payloadSignature, () => {
    if (mode.value !== "single" || !hasPreviewed.value || !autoPreview.value)
      return;
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      // 窗口内切到批量模式 / 关掉开关：不再发单模型预览请求
      if (mode.value === "single" && hasPreviewed.value && autoPreview.value) {
        void runPreview();
      }
    }, 600);
  });
  watch(mode, clearTimer);
  onBeforeUnmount(clearTimer);

  return { autoPreview };
}
