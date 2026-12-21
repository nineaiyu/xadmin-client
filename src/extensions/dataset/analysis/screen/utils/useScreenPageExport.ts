import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import type { DashboardCard } from "@/extensions/dataset/api/dataset/datasets";
import type { CardRenderHandle, PaneRenderHandle } from "./screenExportFiles";
import { collectPageTiles } from "./screenPageSnapshot";
import { composeScreenSnapshot } from "./screenSnapshot";

/**
 * 页面截图导出（大屏投屏页）：按窗格 / 卡片的实际矩形合成为一张整屏 PNG，
 * 与「快照长图」的纵向堆叠互补。媒体窗格由 ScreenPane 提供图片地址 / 视频帧，
 * 自定义 HTML 只能占位（同源与沙箱限制）。
 */
export function useScreenPageExport(deps: {
  isCanvas: () => boolean;
  currentCards: () => Pick<DashboardCard, "id" | "title" | "chart_type">[];
  cardRefs: () => Record<string, CardRenderHandle | undefined>;
  paneRefs: () => Record<string, PaneRenderHandle | null>;
  layoutPanes: () => { pk?: string; rotate?: number }[];
  /** 当前形态的舞台根元素（轮播 / 栅格画布 / 自由画布各取各的采样原点） */
  stageEl: () => HTMLElement | null;
  screenTitle: () => string;
  isDark: () => boolean;
  canvasColors?: () => {
    background: string;
    bottom?: string;
    surface?: string;
  };
}) {
  const { t } = useI18n();
  const exporting = ref(false);

  const exportScreenPage = async () => {
    if (exporting.value) return;
    const root = deps.stageEl();
    if (!root) return;
    exporting.value = true;
    try {
      const { tiles, width, height } = await collectPageTiles({
        isCanvas: deps.isCanvas(),
        root,
        currentCards: deps.currentCards(),
        cardRefs: deps.cardRefs(),
        paneRefs: deps.paneRefs(),
        layoutPanes: deps.layoutPanes()
      });
      if (tiles.length === 0) {
        message(t("dataScreen.exportNoChart"), { type: "warning" });
        return;
      }
      const missing = tiles.filter(
        tile => !tile.bare && !tile.image && !tile.imageSrc && !tile.text
      ).length;
      const blob = await composeScreenSnapshot({
        tiles,
        title: deps.screenTitle(),
        isDark: deps.isDark(),
        layout: "grid",
        canvasWidth: width,
        canvasHeight: height,
        missing,
        note: count => t("dataScreen.exportSnapshotNote", { count }),
        canvas: deps.canvasColors?.()
      });
      if (!blob) {
        message(t("dataScreen.exportNoChart"), { type: "warning" });
        return;
      }
      const { downloadBlob, safeFileName } =
        await import("@/utils/imageExport");
      downloadBlob(
        blob,
        `${safeFileName(deps.screenTitle(), "screen")}-page.png`
      );
    } catch {
      // 采样 / 合成 / 下载失败：给出可读提示（此前异常逃逸，
      // 表现为「点了页面截图什么都没发生」）
      message(t("results.failed"), { type: "warning" });
    } finally {
      exporting.value = false;
    }
  };

  return { exporting, exportScreenPage };
}
