import { ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { systemCodeGenApi } from "@/api/system/codegen";
import type { CodegenModelItem } from "@/api/system/codegen";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 代码生成模型清单。
 *
 * 模型清单与字段计划各有独立权限点：无 `models:SystemCodeGen` 时不发请求
 * （页面按权限给出说明条，而不是空下拉），因此这里不做「失败即空」的兜底。
 */
export function useCodegenModels({
  t,
  canLoadModels
}: {
  t: TFunction;
  canLoadModels: boolean;
}) {
  const models = ref<CodegenModelItem[]>([]);
  const modelsLoading = ref(false);
  const modelsError = ref("");

  async function loadModels() {
    if (!canLoadModels) return;
    modelsLoading.value = true;
    modelsError.value = "";
    try {
      const res = await systemCodeGenApi.models().catch(error => {
        modelsError.value = normalizeError(error).detail || t("results.failed");
        return null;
      });
      if (!res) return;
      if (!isSuccess(res)) {
        modelsError.value = String(res.detail ?? t("results.failed"));
        return;
      }
      models.value = res.data ?? [];
    } finally {
      modelsLoading.value = false;
    }
  }

  return { models, modelsLoading, modelsError, loadModels };
}
