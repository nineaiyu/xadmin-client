import { ref, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import {
  systemCodeGenApi,
  type CodegenArtifact,
  type CodegenPayload
} from "@/api/system/codegen";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 实时预览：手动预览后按载荷防抖自动刷新右侧产物。
 *
 * 请求带序号，只接受最新一次响应——快速连点、切模型（loadPlan 清场）时
 * 旧响应不得写回当前模型的产物 / 错误条，也不得提前收口加载态。
 */
export function useCodegenPreview({
  t,
  buildPayload,
  isReady,
  artifacts
}: {
  t: TFunction;
  buildPayload: () => CodegenPayload;
  /** 当前是否具备预览条件（已选模型） */
  isReady: () => boolean;
  artifacts: Ref<CodegenArtifact[]>;
}) {
  const previewLoading = ref(false);
  const previewError = ref("");
  const hasPreviewed = ref(false);
  /** 预览请求序号：过期响应一律丢弃 */
  let previewSeq = 0;

  async function runPreview() {
    if (!isReady()) return;
    const seq = ++previewSeq;
    previewLoading.value = true;
    previewError.value = "";
    try {
      const res = await systemCodeGenApi
        .preview(buildPayload())
        .catch(error => {
          if (seq === previewSeq)
            previewError.value =
              normalizeError(error).detail || t("results.failed");
          return null;
        });
      // 过期响应（已切模型 / 已有更新的预览）直接丢弃，不落位也不改加载态
      if (seq !== previewSeq) return;
      if (!res) return;
      if (!isSuccess(res)) {
        previewError.value = String(res.detail ?? t("results.failed"));
        return;
      }
      artifacts.value = res.data ?? [];
    } finally {
      if (seq === previewSeq) previewLoading.value = false;
    }
  }

  /** 手动预览：同时开启「首次预览后自动刷新」 */
  async function handlePreview() {
    if (!isReady()) return;
    hasPreviewed.value = true;
    await runPreview();
  }

  /** 清场（切模型 / 载入方案）：作废在途预览，旧产物与错误条不得留到新模型 */
  function invalidatePreview() {
    previewSeq += 1;
    previewError.value = "";
    previewLoading.value = false;
  }

  return {
    previewLoading,
    previewError,
    hasPreviewed,
    runPreview,
    handlePreview,
    invalidatePreview
  };
}
