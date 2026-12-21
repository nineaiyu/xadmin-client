import { computed, watch, type ComputedRef, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { AiConsoleFeature } from "@/api/ai/ai";
import type { AiFeatureEntry } from "../types";
import DocIcon from "~icons/ep/document";
import DataIcon from "~icons/ep/data-analysis";
import ActionIcon from "~icons/ri/terminal-window-line";

/**
 * 左栏入口装配：按权限点组装（无权限的入口不出现），并派生当前入口。
 *
 * 权限变化时当前入口可能不可见：回落到第一个可用入口。
 */
export function useAiFeatureNav(deps: {
  feature: Ref<AiConsoleFeature>;
  canAsk: ComputedRef<boolean>;
  canInterpret: ComputedRef<boolean>;
  canExecute: ComputedRef<boolean>;
}) {
  const { t } = useI18n();

  const entries = computed<AiFeatureEntry[]>(() => {
    const list: AiFeatureEntry[] = [];
    if (deps.canAsk.value) {
      list.push({
        key: "docs",
        title: t("ai.featureDocs"),
        description: t("ai.featureDocsDesc"),
        icon: DocIcon
      });
    }
    if (deps.canInterpret.value) {
      list.push({
        key: "nl",
        title: t("ai.featureNl"),
        description: t("ai.featureNlDesc"),
        icon: DataIcon
      });
    }
    if (deps.canExecute.value) {
      list.push({
        key: "action",
        title: t("ai.featureAction"),
        description: t("ai.featureActionDesc"),
        icon: ActionIcon
      });
    }
    return list;
  });

  const activeEntry = computed(
    () =>
      entries.value.find(item => item.key === deps.feature.value) ??
      entries.value[0] ??
      null
  );

  watch(entries, list => {
    if (list.length && !list.some(item => item.key === deps.feature.value)) {
      deps.feature.value = list[0].key;
    }
  });

  return { entries, activeEntry };
}
