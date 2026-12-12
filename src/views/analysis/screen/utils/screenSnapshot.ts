import { chartColorScheme } from "@/utils/chartTheme";
import { useUserStoreHook } from "@/store/modules/user";
import { formatWatermarkTime } from "@/utils/watermark";
import type { SnapshotTile } from "@/utils/snapshotComposite";

/**
 * 大屏快照合成的接线层（行数门禁）：
 * 把收集到的瓦片合成为单张 PNG，叠加标题、时间戳、水印与降级说明。
 * 两种出口共用：flow（纵向长图）与 grid（按页面矩形还原的整屏图）。
 * 底色优先取页面画布令牌（与页面氛围底 / 玻璃卡片一致），取不到时回退主题导出色。
 */
export async function composeScreenSnapshot(options: {
  tiles: SnapshotTile[];
  title: string;
  isDark: boolean;
  /** 布局：flow 纵向长图 / grid 页面矩形还原（默认 flow） */
  layout?: "flow" | "grid";
  /** grid 布局的内容区尺寸（页面快照必传） */
  canvasWidth?: number;
  canvasHeight?: number;
  /** 页面上缺失的内容数（无位图且无文本），用于页眉降级说明 */
  missing: number;
  /** 降级说明文案（仅 missing > 0 时调用） */
  note: (_count: number) => string;
  canvas?: { background: string; bottom?: string; surface?: string };
}): Promise<Blob | null> {
  const scheme = chartColorScheme(options.isDark);
  const user = useUserStoreHook();
  const { composeSnapshotPng } = await import("@/utils/snapshotComposite");
  return composeSnapshotPng(options.tiles, {
    layout: options.layout ?? "flow",
    canvasWidth: options.canvasWidth,
    canvasHeight: options.canvasHeight,
    title: options.title,
    background: options.canvas?.background ?? scheme.exportBg,
    backgroundBottom: options.canvas?.bottom,
    surface: options.canvas?.surface,
    textColor: scheme.text,
    mutedColor: scheme.textSecondary,
    note: options.missing ? options.note(options.missing) : undefined,
    watermark: `${user.nickname || user.username} ${formatWatermarkTime()}`
  });
}
