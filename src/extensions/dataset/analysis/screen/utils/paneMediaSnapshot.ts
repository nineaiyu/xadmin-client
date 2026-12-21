import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import type { ExportedImage } from "@/utils/imageExport";
import type { CollectedTile } from "./screenExportFiles";

/** 视频当前帧 → 位图；跨域视频污染画布 / 无画面时返回 null（降级到封面或占位） */
async function captureVideoFrame(
  root: HTMLElement | null | undefined
): Promise<ExportedImage | null> {
  const video = root?.querySelector("video");
  if (!video || !video.videoWidth || !video.videoHeight) return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, "image/png")
    );
    return blob ? { blob, extension: "png" } : null;
  } catch {
    return null;
  }
}

/**
 * 文本 / 时钟 / 图片 / 视频 / 自定义 HTML 窗格的快照内容（ScreenPane 只留接线）：
 * - 文本、时钟按文本导出；
 * - 图片取原图地址，视频取当前帧（无则用封面）；
 * - 自定义 HTML 受同源 / 沙箱限制只能占位；
 * - 仪表盘 / 指标窗格返回 null，由调用方逐卡收集。
 */
export async function buildPaneSnapshotTiles(options: {
  pane: ScreenLayoutPane;
  paneTitle: string;
  clock?: string;
  root: HTMLElement | null | undefined;
  labels: { imageMissing: string; video: string; html: string };
}): Promise<CollectedTile[] | null> {
  const { pane, paneTitle, root, labels } = options;
  if (pane.type === "text" || pane.type === "clock") {
    return [
      {
        title: paneTitle,
        image: null,
        text:
          pane.type === "text" ? pane.text || "" : options.clock || "--:--:--",
        textKind: pane.type === "text" ? "body" : "value"
      }
    ];
  }
  if (pane.type === "image") {
    return [
      {
        title: paneTitle,
        image: null,
        imageSrc: pane.url || undefined,
        fit: pane.fit ?? "cover",
        text: pane.url ? undefined : labels.imageMissing,
        textKind: "body"
      }
    ];
  }
  if (pane.type === "video") {
    const frame = await captureVideoFrame(root);
    return [
      {
        title: paneTitle,
        image: frame,
        imageSrc: frame ? undefined : pane.poster || undefined,
        fit: pane.fit === "contain" ? "contain" : "cover",
        text: !frame && !pane.poster ? labels.video : undefined,
        textKind: "body"
      }
    ];
  }
  if (pane.type === "html") {
    // iframe 抓不到：优先用窗格配置的快照封面，没有封面才占位
    return [
      {
        title: paneTitle,
        image: null,
        imageSrc: pane.cover || undefined,
        fit: "cover",
        text: pane.cover ? undefined : labels.html,
        textKind: "body"
      }
    ];
  }
  return null;
}
