import { ref } from "vue";
import type { Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { SavedPlan } from "./plan-service";
import { createCodegenPlanActions } from "./codegenPlanActions";
import type { CodegenFormState } from "./payload";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 生成方案的加载 / 保存 / 重命名 / 删除 / 导入（服务端存储）。 */
export function useCodegenPlans({
  t,
  state,
  pendingPlanState,
  planError,
  loadPlan
}: {
  t: TFunction;
  state: CodegenFormState;
  pendingPlanState: Ref<CodegenFormState | null>;
  /** 模型计划装载错误：载入方案后按结果决定提示成功还是失败 */
  planError: Ref<string>;
  loadPlan: (label: string) => Promise<void>;
}) {
  const savedPlans = ref<SavedPlan[]>([]);
  const actions = createCodegenPlanActions({
    t,
    state,
    pendingPlanState,
    planError,
    loadPlan,
    savedPlans
  });
  return {
    savedPlans,
    ...actions
  };
}
