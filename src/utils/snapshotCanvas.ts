import { PADDING, TEXT_LINE_HEIGHT, TILE_TITLE_HEIGHT } from "./snapshotLayout";
import type { SnapshotOptions, SnapshotTile } from "./snapshotLayout";

/**
 * 快照合成的 canvas 绘制辅助：图片加载（blob / 外部地址）与卡片、文本、
 * 页眉、水印的绘制原语。只依赖 2d 上下文，不关心布局怎么算。
 */

/** canvas 单边像素上限（Chromium 16384 截断保护，留余量） */
export const CANVAS_MAX_EDGE = 15_000;
/** 水印平铺网格参数（独立导出供测试） */
export const WATERMARK_GRID = {
  gapX: 260,
  gapY: 170,
  rotate: -0.38,
  alpha: 0.05,
  fontSize: 15
};

export interface TileBox {
  tile: SnapshotTile;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 外部图片地址 → HTMLImageElement；跨域需服务端允许 CORS，失败返回 null（降级占位） */
export function loadImageSrc(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** blob → HTMLImageElement（objectURL 方式，Safari/WebKit 稳定）；失败返回 null */
export function loadImage(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    const done = (result: HTMLImageElement | null) => {
      URL.revokeObjectURL(url);
      resolve(result);
    };
    image.onload = () => done(image);
    image.onerror = () => done(null);
    image.src = url;
  });
}

function drawRoundedCard(
  ctx: CanvasRenderingContext2D,
  box: TileBox,
  surface: string,
  textColor: string,
  mutedColor: string
) {
  const radius = 10;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(box.x, box.y, box.width, box.height, radius);
  } else {
    // 旧 WebKit 无 roundRect：直角矩形降级（仅圆角视觉差异）
    ctx.rect(box.x, box.y, box.width, box.height);
  }
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = mutedColor;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.globalAlpha = 1;
  // 窗格底板只画表面；有标题的卡片才画标题条
  if (box.tile.bare) return;
  ctx.fillStyle = textColor;
  ctx.font = "600 15px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "middle";
  const maxTitleWidth = box.width - 24;
  let title = String(box.tile.title ?? "");
  while (ctx.measureText(title).width > maxTitleWidth && title.length > 1) {
    title = `${title.slice(0, -2)}…`;
  }
  ctx.fillText(title, box.x + 12, box.y + TILE_TITLE_HEIGHT / 2 + 4);
}

/** 按像素宽度逐字折行（canvas 量宽，正文卡用） */
function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const paragraph of String(text).split("\n")) {
    let line = "";
    for (const char of paragraph) {
      const next = line + char;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line = next;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** 文本卡内容：数值卡大号居中，正文卡按可用行数截断折行 */
function drawTileText(
  ctx: CanvasRenderingContext2D,
  box: TileBox,
  text: string,
  kind: "value" | "body",
  textColor: string
) {
  const areaX = box.x + 16;
  const areaY = box.y + TILE_TITLE_HEIGHT + 8;
  const areaW = Math.max(box.width - 32, 1);
  const areaH = Math.max(box.height - TILE_TITLE_HEIGHT - 16, 1);
  ctx.fillStyle = textColor;
  ctx.textBaseline = "top";
  if (kind === "value") {
    ctx.font = "700 32px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    let value = String(text);
    while (ctx.measureText(value).width > areaW && value.length > 1) {
      value = `${value.slice(0, -2)}…`;
    }
    ctx.fillText(value, areaX + areaW / 2, areaY + areaH / 2 - 16);
    ctx.textAlign = "left";
    return;
  }
  ctx.font = "14px system-ui, -apple-system, sans-serif";
  const lines = wrapCanvasText(ctx, text, areaW);
  const maxLines = Math.max(1, Math.floor(areaH / TEXT_LINE_HEIGHT));
  lines.slice(0, maxLines).forEach((line, index) => {
    const clipped =
      index === maxLines - 1 && lines.length > maxLines ? `${line}…` : line;
    ctx.fillText(clipped, areaX, areaY + index * TEXT_LINE_HEIGHT);
  });
}

function drawTileContent(
  ctx: CanvasRenderingContext2D,
  box: TileBox,
  image: HTMLImageElement | null,
  textColor: string,
  mutedColor: string
) {
  // 窗格底板只有表面，不画占位符
  if (box.tile.bare) return;
  const areaX = box.x + 10;
  const areaY = box.y + TILE_TITLE_HEIGHT;
  const areaW = box.width - 20;
  const areaH = box.height - TILE_TITLE_HEIGHT - 10;
  if (!image) {
    // 无位图但有文本（指标卡数值 / 文本窗格 / 时钟）：按文本绘制，不再整块丢失
    if (box.tile.text) {
      drawTileText(
        ctx,
        box,
        box.tile.text,
        box.tile.textKind ?? "body",
        textColor
      );
      return;
    }
    // 占位卡：明示「无图表」
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = mutedColor;
    ctx.font = "13px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("—", areaX + areaW / 2, areaY + areaH / 2);
    ctx.textAlign = "left";
    ctx.globalAlpha = 1;
    return;
  }
  if (box.tile.fit === "fill") {
    ctx.drawImage(image, areaX, areaY, areaW, areaH);
    return;
  }
  // 图表位图 contain（不裁剪、不放大）；图片窗格按 object-fit 还原（允许放大）
  const contain = box.tile.fit !== "cover";
  const containScale = box.tile.imageSrc
    ? Math.min(areaW / image.width, areaH / image.height)
    : Math.min(areaW / image.width, areaH / image.height, 1);
  const scale = contain
    ? containScale
    : Math.max(areaW / image.width, areaH / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  if (!contain) {
    // cover 会溢出图区：裁剪到卡片内容区域，避免压住标题与相邻卡片
    ctx.save();
    ctx.beginPath();
    ctx.rect(areaX, areaY, areaW, areaH);
    ctx.clip();
  }
  ctx.drawImage(image, areaX + (areaW - w) / 2, areaY + (areaH - h) / 2, w, h);
  if (!contain) ctx.restore();
}

/** 页眉：标题 + 时间戳（缺省当前时间）+ 可选降级说明 */
export function drawHeader(
  ctx: CanvasRenderingContext2D,
  options: SnapshotOptions,
  width: number,
  textColor: string,
  mutedColor: string
) {
  ctx.fillStyle = textColor;
  ctx.font = "700 22px system-ui, -apple-system, sans-serif";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(options.title, PADDING, PADDING + 26);
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = mutedColor;
  ctx.font = "13px system-ui, -apple-system, sans-serif";
  const timestamp =
    options.timestamp ?? new Date().toLocaleString("sv-SE").replace("T", " ");
  ctx.fillText(timestamp, PADDING, PADDING + 50);
  if (options.note) {
    ctx.textAlign = "right";
    ctx.fillText(options.note, width - PADDING, PADDING + 50);
    ctx.textAlign = "left";
  }
  ctx.globalAlpha = 1;
}

/** 水印平铺（斜排网格；与站点水印同思路的低干扰参数） */
export function drawWatermark(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  height: number,
  mutedColor: string
) {
  ctx.save();
  ctx.globalAlpha = WATERMARK_GRID.alpha;
  ctx.fillStyle = mutedColor;
  ctx.font = `${WATERMARK_GRID.fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.rotate(WATERMARK_GRID.rotate);
  const diagonal = width + height;
  for (let x = -height; x < diagonal; x += WATERMARK_GRID.gapX) {
    for (let y = 0; y < diagonal; y += WATERMARK_GRID.gapY) {
      ctx.fillText(text, x, y);
    }
  }
  ctx.restore();
}

/** 单个瓦片绘制：有 rotate 时绕盒中心旋转（页面上的窗格旋转是视觉旋转） */
export function drawTileBox(
  ctx: CanvasRenderingContext2D,
  box: TileBox,
  image: HTMLImageElement | null,
  options: SnapshotOptions
) {
  const surface = options.surface ?? options.background;
  const rotate = box.tile.rotate ?? 0;
  if (!rotate) {
    drawRoundedCard(ctx, box, surface, options.textColor, options.mutedColor);
    drawTileContent(ctx, box, image, options.textColor, options.mutedColor);
    return;
  }
  ctx.save();
  ctx.translate(box.x + box.width / 2, box.y + box.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  const local: TileBox = { ...box, x: -box.width / 2, y: -box.height / 2 };
  drawRoundedCard(ctx, local, surface, options.textColor, options.mutedColor);
  drawTileContent(ctx, local, image, options.textColor, options.mutedColor);
  ctx.restore();
}
