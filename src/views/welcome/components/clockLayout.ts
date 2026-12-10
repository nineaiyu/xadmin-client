/**
 * 点阵时钟布局（自 ChartClock 抽出的纯函数，单测守护「点阵必须完整落在画布内」）。
 * 一切尺度以「半径 + 1」为单位 u：一行 8 位（6 数字 + 2 冒号）= 7 × pitch + 14 个单位宽，
 * 10 行字模高 20 个单位。卡头（日期标题 + 图标块，与统计卡同一套模板）由 DOM 覆盖层占据顶部，
 * 点阵在卡头以下的剩余区域垂直居中。
 */
export interface ClockLayout {
  /** 几何半径：决定字模占位与小球物理 */
  radius: number;
  /** 绘制半径：点径不足 1px 时加粗到近连笔，避免抗锯齿把圆点摊成灰雾 */
  dotRadius: number;
  marginLeft: number;
  marginTop: number;
}

const ROWS = 20;
/** 卡头占位：上内边距 20 + 图标块 32（与 ChartClock 卡头模板的 px-5 pt-5 / size-8 对应） */
export const HEADER_H = 52;
/** 卡头与点阵的间距 */
export const HEADER_GAP = 8;
/** 点阵与卡片底边的留白 */
const BOTTOM_PAD = 8;

export const computeClockLayout = (
  width: number,
  height: number,
  pitch: number
): ClockLayout => {
  const columns = 7 * pitch + 14;
  const top = HEADER_H + HEADER_GAP;
  const availH = Math.max(22, height - top - BOTTOM_PAD);
  // 宽 / 高两个预算取较小者并留 2% 余量。半径不设「可见性下限」——下限一旦把
  // 单位抬高，点阵就越过画布被卡片裁切（窄卡槽下秒个位缺失即此因）；极小值只防
  // 隐藏容器（0 尺寸）时的非法参数，绘制自然不可见
  const unit = Math.max(
    0.2,
    Math.min((width - 8) / columns, availH / ROWS) * 0.98
  );
  const radius = Math.max(0.1, unit - 1);
  const u = radius + 1;
  return {
    radius,
    // 点径 < 1px 时 1:1 圆点几乎不可见：加粗到 0.9u（点与点仅留发丝缝）。
    // 0.9u 仍在 20u 高 / 119u 宽预算内，位置与边距不变、不会被裁
    dotRadius: radius < 1 ? 0.9 * u : radius,
    marginLeft: Math.max(2, (width - (columns * u - 1)) / 2),
    marginTop: top + Math.max(0, (availH - ROWS * u) / 2)
  };
};
