import type { ExportedImage } from "@/utils/imageExport";

/**
 * 快照合成的布局与文本度量（纯函数，不依赖 canvas 上下文）：flow 纵向流式
 * 排布的逐卡盒位计算、文本卡高度估算，以及绘制链路共用的几何常量。
 *
 * 纯逻辑独立成文件，既是 canvas 绘制的输入，也便于 vitest 直接覆盖
 * （jsdom 无 2d 上下文，绘制链路只能由 E2E 覆盖）。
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

/** flow 布局缺省内容宽度 */
export const FLOW_DEFAULT_WIDTH = 1080;
/** 画布内边距 */
export const PADDING = 24;
/** 页眉高度（标题 + 时间戳） */
export const HEADER_HEIGHT = 72;
/** 卡片标题区高度 */
export const TILE_TITLE_HEIGHT = 34;
/** 相邻卡片纵向间距 */
export const TILE_GAP = 16;
/** 无图无文本卡片的固定占位高度 */
export const PLACEHOLDER_MIN_HEIGHT = 200;
/** 文本卡：数值卡固定高度（大号数字单行），正文卡按下限 + 估算行数增高 */
export const TEXT_VALUE_HEIGHT = 150;
export const TEXT_BODY_MIN_HEIGHT = 160;
export const TEXT_LINE_HEIGHT = 22;
export const TEXT_PADDING_X = 32;
/** 估算行数用的平均字符宽（CJK ≈ 14px，纯函数不依赖 canvas 量宽） */
export const TEXT_CHAR_WIDTH = 14;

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
