import type { Ref } from "vue";
import type { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { systemCodeGenApi } from "@/api/system/codegen";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import {
  importPlan,
  listPlans,
  removePlan,
  savePlan,
  type SavedPlan
} from "./plan-service";
import { normalizeFormState, type CodegenFormState } from "./payload";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 生成方案操作接线（自 useCodegenPlans 抽出，行为不变）：
 * 加载 / 保存 / 重命名 / 删除 / 导入（服务端存储），失败统一带服务端 detail。
 */
export function createCodegenPlanActions({
  t,
  state,
  pendingPlanState,
  planError,
  loadPlan,
  savedPlans
}: {
  t: TFunction;
  state: CodegenFormState;
  pendingPlanState: Ref<CodegenFormState | null>;
  planError: Ref<string>;
  loadPlan: (label: string) => Promise<void>;
  savedPlans: Ref<SavedPlan[]>;
}) {
  const notifyFailure = (key: string, error: unknown) =>
    message(
      t("labels.labelValue", {
        label: t(key),
        value: normalizeError(error).detail
      }),
      { type: "error" }
    );

  async function refreshPlans() {
    savedPlans.value = await listPlans();
  }

  async function onSavePlan(name: string, isShared: boolean) {
    try {
      savedPlans.value = await savePlan(
        name,
        { ...state, fields: [...state.fields] },
        isShared
      );
      message(t("codegen.planSaved"), { type: "success" });
    } catch (error) {
      notifyFailure("codegen.planSaveFailed", error);
    }
  }

  async function onLoadPlan(plan: SavedPlan) {
    const restored = normalizeFormState(plan.state);
    pendingPlanState.value = restored;
    Object.assign(state, restored);
    state.fields = [...restored.fields];
    if (state.model) {
      await loadPlan(state.model);
      // 字段计划装载失败时不能先报「方案已载入」：文案要与实际结果一致
      if (planError.value) {
        message(planError.value, { type: "error" });
        return;
      }
    }
    message(t("codegen.planLoaded"), { type: "success" });
  }

  async function onUpdatePlan(
    pk: string,
    patch: { name?: string; is_shared?: boolean }
  ) {
    try {
      const res = await systemCodeGenApi.planUpdate(pk, patch);
      if (!res || !isSuccess(res)) {
        throw new Error(
          String(res?.detail ?? t("codegen.planOperationFailed"))
        );
      }
      await refreshPlans();
      message(t("codegen.planUpdated"), { type: "success" });
    } catch (error) {
      notifyFailure("codegen.planUpdateFailed", error);
    }
  }

  async function onRemovePlan(pk: string) {
    try {
      savedPlans.value = await removePlan(pk);
      message(t("codegen.planDeleted"), { type: "success" });
    } catch (error) {
      notifyFailure("codegen.planDeleteFailed", error);
    }
  }

  async function onImportPlans(json: string) {
    try {
      await importPlan(json);
      await refreshPlans();
      message(t("codegen.planImported"), { type: "success" });
    } catch (error) {
      notifyFailure("codegen.planImportFailed", error);
    }
  }

  return {
    refreshPlans,
    onSavePlan,
    onLoadPlan,
    onUpdatePlan,
    onRemovePlan,
    onImportPlans
  };
}
