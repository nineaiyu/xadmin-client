/**
 * 仪表盘 / 大屏快照合成（纯前端，零新依赖）：逐卡图表位图（renderEchartsImage
 * 产物）合成为单张 PNG 长图，叠加标题 / 时间戳 / 水印，浏览器直接下载。
 * 没有位图的卡片（指标卡数值 / 文本窗格 / 时钟）按文本绘制，不整块丢弃。
 *
 * 两种布局：
 * - flow  纵向流式（等宽逐卡下排）——大屏 ZIP 导出的同源图像序列复用；
 * - grid  坐标还原（按卡片在页面上的实际矩形摆放）——仪表盘按 el-card rect 采样。
 *
 * 本文件只保留入口编排：布局与文本度量在 snapshotLayout，图片加载与 canvas
 * 绘制原语在 snapshotCanvas；两者在此 re-export，调用方 import 路径不变。
 * canvas 绘制链路依赖浏览器环境（jsdom 无 2d 上下文），纯逻辑（flow 布局计算、
 * 水印网格参数）独立导出供 vitest 覆盖。
 */

import {
  CANVAS_MAX_EDGE,
  drawHeader,
  drawTileBox,
  drawWatermark,
  loadImage,
  loadImageSrc
} from "./snapshotCanvas";
import type { TileBox } from "./snapshotCanvas";
import {
  FLOW_DEFAULT_WIDTH,
  HEADER_HEIGHT,
  PADDING,
  layoutFlowTiles
} from "./snapshotLayout";
import type { SnapshotOptions, SnapshotTile } from "./snapshotLayout";

export type { SnapshotOptions, SnapshotTile } from "./snapshotLayout";
export { layoutFlowTiles } from "./snapshotLayout";
export { WATERMARK_GRID } from "./snapshotCanvas";

/**
 * 合成快照 PNG；tiles 全部无图或 canvas 不可用时返回 null（调用方提示）。
 */
export async function composeSnapshotPng(
  tiles: SnapshotTile[],
  options: SnapshotOptions
): Promise<Blob | null> {
  if (tiles.length === 0) return null;
  const { background, textColor, mutedColor } = options;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // 位图先行加载（布局需要图像宽高比）：内部 blob 优先，图片窗格回落到外部地址
  const images = await Promise.all(
    tiles.map(tile => {
      if (tile.image) return loadImage(tile.image.blob);
      if (tile.imageSrc) return loadImageSrc(tile.imageSrc);
      return null;
    })
  );

  let contentWidth: number;
  let boxes: TileBox[];
  let contentHeight: number;
  if (options.layout === "grid") {
    contentWidth = options.canvasWidth ?? 0;
    boxes = tiles.map(tile => ({
      tile,
      x: tile.x ?? 0,
      y: tile.y ?? 0,
      width: tile.width ?? 0,
      height: tile.height ?? 0
    }));
    contentHeight =
      options.canvasHeight ??
      boxes.reduce((max, box) => Math.max(max, box.y + box.height), 0);
  } else {
    contentWidth = options.targetWidth ?? FLOW_DEFAULT_WIDTH;
    const aspects = tiles.map((_tile, index) => {
      const image = images[index];
      return image && image.height > 0 ? image.width / image.height : null;
    });
    const { boxes: flowBoxes, totalHeight } = layoutFlowTiles(
      tiles.map((tile, index) => ({
        title: tile.title,
        aspect: aspects[index],
        text: tile.text,
        textKind: tile.textKind
      })),
      contentWidth
    );
    boxes = flowBoxes.map((box, index) => ({ tile: tiles[index], ...box }));
    contentHeight = totalHeight;
  }

  const fullWidth = contentWidth + PADDING * 2;
  const fullHeight = HEADER_HEIGHT + contentHeight + PADDING * 2;
  // 超高长图整体缩放（浏览器 canvas 尺寸上限），清晰度优先保宽
  const scale = Math.min(
    1,
    CANVAS_MAX_EDGE / fullWidth,
    CANVAS_MAX_EDGE / fullHeight
  );
  canvas.width = Math.round(fullWidth * scale);
  canvas.height = Math.round(fullHeight * scale);
  ctx.scale(scale, scale);

  if (options.backgroundBottom) {
    const gradient = ctx.createLinearGradient(0, 0, 0, fullHeight);
    gradient.addColorStop(0, background);
    gradient.addColorStop(1, options.backgroundBottom);
    ctx.fillStyle = gradient;
  } else {
    ctx.fillStyle = background;
  }
  ctx.fillRect(0, 0, fullWidth, fullHeight);
  drawHeader(ctx, options, fullWidth, textColor, mutedColor);
  ctx.translate(PADDING, HEADER_HEIGHT);
  boxes.forEach((box, index) => {
    drawTileBox(ctx, box, images[index], options);
  });
  if (options.watermark) {
    ctx.translate(-PADDING, -HEADER_HEIGHT);
    drawWatermark(ctx, options.watermark, fullWidth, fullHeight, mutedColor);
  }
  return await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}
