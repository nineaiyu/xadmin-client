import { ref, type Ref } from "vue";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { choiceValue } from "@/utils/dict";
import {
  listScreenVersions,
  type ScreenChoiceValue,
  type ScreenItem
} from "@/extensions/dataset/api/dataset/analysis";
import type { VersionHistoryRow } from "@/components/VersionHistoryDialog";
import { createScreenVersionActions } from "./screenVersions";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 设计器的版本历史入口（自 designer.vue 抽出，行数门禁）：
 * 弹窗可见性、历史行装载、行副标题（布局模式）与回滚动作。
 *
 * 回滚只更新服务端返回的主表状态；两份画布载荷如何装回编辑器、选中与脏标记
 * 如何重置由调用方的 `onRestored` 决定（与保存链路同一套载荷口径）。
 */
export function useDesignerVersions(deps: {
  t: TFunction;
  screen: Ref<ScreenItem | null>;
  saving: Ref<boolean>;
  readonly: Ref<boolean>;
  preview: Ref<boolean>;
  /** 回滚成功：把服务端恢复的两份载荷重新装进编辑器 */
  onRestored: (updated: ScreenItem) => void;
}) {
  const versionsVisible = ref(false);
  const { rollbackTo } = createScreenVersionActions({
    t: deps.t,
    screen: deps.screen,
    saving: deps.saving,
    readonly: deps.readonly,
    preview: deps.preview
  });

  async function loadVersions(): Promise<VersionHistoryRow[]> {
    if (!deps.screen.value) return [];
    const res = await listScreenVersions(deps.screen.value.pk);
    if (!isSuccess(res)) throw new Error(res.detail ?? "");
    return (res.data ?? []) as VersionHistoryRow[];
  }

  const versionMeta = (row: VersionHistoryRow) =>
    choiceValue(row.layout_mode as ScreenChoiceValue) === "free"
      ? deps.t("dataScreen.modeFree")
      : deps.t("dataScreen.modeGrid");

  /** 回滚：成功后关窗、提示，并交回调重装载荷 */
  async function onRollback(version: number) {
    const updated = await rollbackTo(version);
    if (!updated) return;
    deps.onRestored(updated);
    versionsVisible.value = false;
    message(deps.t("dataScreen.versionRolledBack", { n: version }), {
      type: "success"
    });
  }

  return { versionsVisible, loadVersions, versionMeta, onRollback };
}
