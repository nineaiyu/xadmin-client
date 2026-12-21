import { h } from "vue";
import type { Ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElTag } from "element-plus";
import { choiceValue } from "@/utils/dict";
import {
  formatPageColumns,
  type PageTableColumn
} from "@/components/RePlusPage";
import type { ScreenItem } from "@/extensions/dataset/api/dataset/analysis";
import type { DashboardItem } from "@/extensions/dataset/api/dataset/datasets";

/**
 * 大屏列表列渲染（自 hook.tsx 抽出，行数门禁）：仪表盘序列（pk 映射名称）与
 * 可见性（LabeledChoiceField → 彩色 tag）。
 */
export function useScreenColumns({
  dashboards
}: {
  dashboards: Ref<DashboardItem[]>;
}) {
  const { t } = useI18n();

  const dashboardName = (pk: string) =>
    dashboards.value.find(item => item.pk === pk)?.name ?? pk;

  const visibilityLabel = (value: string) =>
    value === "shared" ? t("dataScreen.shared") : t("dataScreen.personal");

  const themeLabel = (value: string) => {
    if (value === "light") return t("dataScreen.themeLight");
    if (value === "auto") return t("dataScreen.themeAuto");
    return t("dataScreen.themeDark");
  };

  const listColumnsFormat = (columns: PageTableColumn[]) =>
    formatPageColumns(columns, {
      render_mode: column => {
        column["width"] = 110;
        column["cellRenderer"] = ({ row }) => {
          const mode = String((row as ScreenItem).render_mode ?? "carousel");
          const labelKey =
            mode === "canvas-free"
              ? "dataScreen.modeFree"
              : mode === "canvas-grid"
                ? "dataScreen.modeGrid"
                : "dataScreen.modeCarousel";
          return h(ElTag, { size: "small", type: "info" }, () => t(labelKey));
        };
      },
      dashboards: column => {
        column["minWidth"] = 220;
        column["cellRenderer"] = ({ row }) => {
          const pks = (row as ScreenItem).dashboards || [];
          return h("span", pks.map(pk => dashboardName(pk)).join(" → ") || "—");
        };
      },
      visibility: column => {
        column["cellRenderer"] = ({ row }) => {
          const raw = (row as ScreenItem).visibility;
          const value = choiceValue(raw);
          return h(
            ElTag,
            { size: "small", type: "info", effect: "plain" },
            () => visibilityLabel(value)
          );
        };
      },
      theme: column => {
        column["cellRenderer"] = ({ row }) => {
          const value = choiceValue((row as ScreenItem).theme) || "dark";
          return h(
            ElTag,
            { size: "small", type: "info", effect: "plain" },
            () => themeLabel(value)
          );
        };
      }
    });

  return { listColumnsFormat };
}
