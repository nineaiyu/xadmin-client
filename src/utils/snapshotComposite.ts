import type { ExportedImage } from "@/utils/imageExport";

/**
 * 仪表盘 / 大屏快照合成（纯前端，零新依赖）：逐卡图表位图（renderEchartsImage
 * 产物）合成为单张 PNG 长图，叠加标题 / 时间戳 / 水印，浏览器直接下载。
 * 没有位图的卡片（指标卡数值 / 文本窗格 / 时钟）按文本绘制，不整块丢弃。
 *
 * 两种布局：
 * - flow  纵向流式（等宽逐卡下排）——大屏 ZIP 导出的同源图像序列复用；
 * - grid  坐标还原（按卡片在页面上的实际矩形摆放）——仪表盘按 el-card rect 采样。
 *
 * canvas 绘制链路依赖浏览器环境（jsdom 无 2d 上下文），纯逻辑（flow 布局计算、
 * 水印网格参数）独立导出供 vitest 覆盖。
 */

export interface SnapshotTile {
  /** 卡片标题（绘制在图块上方） */
  title: string;
  /** 图表位图（null = 无图表的占位卡，画空框明示降级） */
  image: ExportedImage | null;
  /**
   * 非图表内容（指标卡数值 / 文本窗格 / 时钟）：image 为空时绘制，
   * 避免快照把页面上看得见的内容整块丢掉。
   */
  text?: string;
  /** 文本语义：value = 大号居中数值，body = 正文自动换行（缺省 body） */
  textKind?: "value" | "body";
  /** 外部图片地址（图片窗格 / 视频封面）：image 为空时按此加载绘制 */
  imageSrc?: string;
  /** 图片填充方式（imageSrc 还原 object-fit；图表位图默认 contain） */
  fit?: "contain" | "cover" | "fill";
  /** 仅绘制卡片表面（窗格底板），不画标题与内容 */
  bare?: boolean;
  /** 视觉旋转角度（度，绕盒中心；几何仍按轴对齐矩形） */
  rotate?: number;
  /** grid 布局坐标（相对内容区，px）；flow 布局忽略 */
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface SnapshotOptions {
  title: string;
  /** 已格式化的时间戳文本（缺省取当前时间） */
  timestamp?: string;
  /** 水印文本（空 = 不叠加） */
  watermark?: string;
  /** 降级说明（如「2 个卡未含图表」），画在页眉右侧 */
  note?: string;
  /** 画布与卡片底色（跟随主题的 exportBg，保证与图表底色一致） */
  background: string;
  /** 纵向渐变底色（缺省纯色）：大屏取页面 --screen-canvas-top / --screen-canvas，避免底色与页面割裂 */
  backgroundBottom?: string;
  /** 卡片表面色（缺省同 background；大屏传半透明 surface，贴合页面玻璃卡片观感） */
  surface?: string;
  /** 页眉 / 卡片标题文本色（亮暗主题分别传） */
  textColor: string;
  /** 次级色（时间戳 / 卡片描边 / 占位符 / 水印），取配色方案 textSecondary */
  mutedColor: string;
  layout: "flow" | "grid";
  /** flow 布局内容宽度（默认 1080） */
  targetWidth?: number;
  /** grid 布局内容区尺寸（rect 空间的宽高，必传） */
  canvasWidth?: number;
  canvasHeight?: number;
}

const FLOW_DEFAULT_WIDTH = 1080;
const PADDING = 24;
const HEADER_HEIGHT = 72;
const TILE_TITLE_HEIGHT = 34;
const TILE_GAP = 16;
const PLACEHOLDER_MIN_HEIGHT = 200;
/** 文本卡：数值卡固定高度（大号数字单行），正文卡按下限 + 估算行数增高 */
const TEXT_VALUE_HEIGHT = 150;
const TEXT_BODY_MIN_HEIGHT = 160;
const TEXT_LINE_HEIGHT = 22;
const TEXT_PADDING_X = 32;
/** 估算行数用的平均字符宽（CJK ≈ 14px，纯函数不依赖 canvas 量宽） */
const TEXT_CHAR_WIDTH = 14;
/** canvas 单边像素上限（Chromium 16384 截断保护，留余量） */
const CANVAS_MAX_EDGE = 15_000;
/** 水印平铺网格参数（独立导出供测试） */
export const WATERMARK_GRID = {
  gapX: 260,
  gapY: 170,
  rotate: -0.38,
  alpha: 0.05,
  fontSize: 15
};

interface TileBox {
  tile: SnapshotTile;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 文本卡内容高度（纯函数）：数值卡固定单行，正文卡按字符数估算行数 */
function textContentHeight(
  text: string,
  kind: "value" | "body",
  targetWidth: number
): number {
  if (kind === "value") return TEXT_VALUE_HEIGHT;
  const usable = Math.max(targetWidth - TEXT_PADDING_X, 1);
  const perLine = Math.max(1, Math.floor(usable / TEXT_CHAR_WIDTH));
  const lines = String(text)
    .split("\n")
    .reduce(
      (total, line) => total + Math.max(1, Math.ceil(line.length / perLine)),
      0
    );
  return Math.max(
    TEXT_BODY_MIN_HEIGHT,
    lines * TEXT_LINE_HEIGHT + TEXT_PADDING_X
  );
}

/** flow 布局计算（纯函数）：返回每卡盒位与内容总高（不含页眉 / 内边距） */
export function layoutFlowTiles(
  tiles: {
    title: string;
    aspect: number | null;
    text?: string;
    textKind?: "value" | "body";
  }[],
  targetWidth: number
): {
  boxes: { x: number; y: number; width: number; height: number }[];
  totalHeight: number;
} {
  const boxes: { x: number; y: number; width: number; height: number }[] = [];
  let y = 0;
  tiles.forEach(item => {
    // 有图按等比换算；无图有文本按文本高度；两者都没有给固定占位高度
    const imageHeight = item.aspect
      ? Math.max(Math.round(targetWidth / item.aspect), PLACEHOLDER_MIN_HEIGHT)
      : item.text
        ? textContentHeight(item.text, item.textKind ?? "body", targetWidth)
        : PLACEHOLDER_MIN_HEIGHT;
    boxes.push({
      x: 0,
      y,
      width: targetWidth,
      height: TILE_TITLE_HEIGHT + imageHeight
    });
    y += TILE_TITLE_HEIGHT + imageHeight + TILE_GAP;
  });
  return { boxes, totalHeight: Math.max(y - TILE_GAP, 0) };
}

/** 外部图片地址 → HTMLImageElement；跨域需服务端允许 CORS，失败返回 null（降级占位） */
function loadImageSrc(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** blob → HTMLImageElement（objectURL 方式，Safari/WebKit 稳定）；失败返回 null */
function loadImage(blob: Blob): Promise<HTMLImageElement | null> {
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

function drawHeader(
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
function drawWatermark(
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
function drawTileBox(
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
