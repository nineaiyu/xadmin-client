import { computed, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { AiConsoleFeature, AiStatus, AiToolsResult } from "@/api/ai/ai";
import type { AiFeatureEntry } from "../types";

/**
 * 右栏文案派生：输入占位、空态提示、示例问题、副标题与左栏页脚。
 *
 * 全部按当前入口取值，切换入口即换口径；示例问题点击即发送，替代「不知道能问
 * 什么」的空白首屏。
 */
export function useAiConsoleTexts(deps: {
  feature: Ref<AiConsoleFeature>;
  ready: ComputedRef<boolean>;
  status: Ref<AiStatus | null>;
  tools: Ref<AiToolsResult | null>;
  activeEntry: ComputedRef<AiFeatureEntry | null>;
}) {
  const { t } = useI18n();

  const placeholder = computed(() => {
    if (deps.feature.value === "nl") return t("ai.nlPlaceholder");
    if (deps.feature.value === "action") return t("ai.actionPlaceholder");
    return t("ai.askPlaceholder");
  });

  const emptyText = computed(() => {
    const name = deps.activeEntry.value?.title ?? t("ai.featureDocs");
    if (deps.feature.value === "nl") {
      // 数据查询依赖「对当前账号可见的数据集」：空态直接给出前置条件，避免首问即失败
      return `${t("ai.emptyMessages", { name })} ${t("ai.nlDatasetHint")}`;
    }
    return t("ai.emptyMessages", { name });
  });

  const examples = computed(() => {
    const prefix =
      deps.feature.value === "nl"
        ? "exampleNl"
        : deps.feature.value === "action"
          ? "exampleAction"
          : "exampleDocs";
    return [1, 2, 3].map(index => t(`ai.${prefix}${index}`));
  });

  const subtitle = computed(() => {
    if (!deps.activeEntry.value) return "";
    if (deps.feature.value === "docs" && deps.status.value) {
      return `${t("ai.knowledgeChunks")}: ${deps.status.value.chunks}`;
    }
    if (deps.feature.value === "action" && deps.tools.value) {
      return t("ai.actionToolCount", { count: deps.tools.value.tools.length });
    }
    return deps.activeEntry.value.description;
  });

  const navFooter = computed(() =>
    deps.ready.value ? t("ai.persistHint") : ""
  );

  return { placeholder, emptyText, examples, subtitle, navFooter };
}
