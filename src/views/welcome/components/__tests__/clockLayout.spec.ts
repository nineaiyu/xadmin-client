import { describe, expect, it } from "vitest";
import { HEADER_GAP, HEADER_H, computeClockLayout } from "../clockLayout";

const PITCH = 15;

const measure = (w: number, h: number) => {
  const layout = computeClockLayout(w, h, PITCH);
  const { radius, dotRadius, marginLeft, marginTop } = layout;
  const u = radius + 1;
  // 字模包围盒：首列圆心 = 左边距 + u，末列圆心 = 左边距 + 7×pitch×u + 13u；
  // 上沿 = 上边距 + u − 点径，下沿 = 上边距 + 19u + 点径
  const left = marginLeft + u - dotRadius;
  const right = marginLeft + 7 * PITCH * u + 13 * u + dotRadius;
  const top = marginTop + u - dotRadius;
  const bottom = marginTop + 19 * u + dotRadius;
  return {
    ...layout,
    u,
    left,
    right,
    top,
    bottom,
    centerX: (left + right) / 2,
    centerY: (top + bottom) / 2
  };
};

describe("computeClockLayout", () => {
  it.each([
    [238, 150], // 1320 视口下的 1/4 卡槽：此前半径下限把单位抬到 2，秒个位被裁
    [167, 150], // ~1040 视口下的最窄 1/4 卡槽：半径不得再设可见性下限
    [264, 150],
    [313, 150],
    [392, 150],
    [700, 200]
  ])("%i×%i 时点阵完整落在画布内且不侵入卡头", (w, h) => {
    const { left, right, top, bottom } = measure(w, h);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(w);
    expect(top).toBeGreaterThanOrEqual(HEADER_H + HEADER_GAP);
    expect(bottom).toBeLessThanOrEqual(h);
  });

  it("点阵在卡头以下的剩余区域垂直居中，水平居中", () => {
    const { centerX, centerY } = measure(238, 150);
    expect(Math.abs(centerX - 238 / 2)).toBeLessThan(1);
    // 卡头占 [0, 60)，底部留白 8：可用区中心 = (60 + 142) / 2
    expect(
      Math.abs(centerY - (HEADER_H + HEADER_GAP + 150 - 8) / 2)
    ).toBeLessThan(0.5);
  });

  it("宽卡片高受限时按可用高度收敛", () => {
    const { top, bottom } = measure(1200, 100);
    expect(top).toBeGreaterThanOrEqual(HEADER_H + HEADER_GAP);
    expect(bottom).toBeLessThanOrEqual(100);
    expect(bottom).toBeGreaterThan(80);
  });

  it("点径不足 1px 时加粗到近连笔，且不超过单位 pitch", () => {
    for (const [w, h] of [
      [167, 150],
      [238, 150]
    ]) {
      const { radius, dotRadius, u } = measure(w, h);
      expect(radius).toBeLessThan(1);
      expect(dotRadius).toBeGreaterThan(radius);
      expect(dotRadius).toBeLessThan(u);
    }
    const { radius, dotRadius } = measure(700, 200);
    expect(radius).toBeGreaterThanOrEqual(1);
    expect(dotRadius).toBe(radius);
  });
});
