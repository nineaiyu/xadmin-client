import { describe, expect, it } from "vitest";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import {
  clampDeltaToDesign,
  clampGroupDelta as clampGroupDeltaBySelection,
  selectionBounds
} from "../freeSelect";
import {
  clampGroupDelta as clampGroupDeltaByBounds,
  groupSnapshot
} from "../freeBoardGeometry";

/**
 * 位移夹取只有一份实现（`freeSelect.clampDeltaToDesign`）：
 * 「选区形态」与「包围盒形态」两个导出面必须给出完全相同的结果。
 */

const DESIGN = { design_w: 1920, design_h: 1080 };

const pane = (
  pk: string,
  box: { x: number; y: number; w: number; h: number }
): ScreenLayoutPane => ({ pk, type: "text", ...box });

const A = pane("a", { x: 100, y: 100, w: 200, h: 100 });
const B = pane("b", { x: 400, y: 200, w: 300, h: 150 });
const PANES = [A, B];

const DELTAS = [
  { dx: 0, dy: 0 },
  { dx: 40, dy: -30 },
  { dx: -500, dy: -500 },
  { dx: 5000, dy: 5000 }
];

describe("组位移夹取（单一实现）", () => {
  it("选区形态与包围盒形态结果逐项一致", () => {
    const bounds = selectionBounds(PANES, ["a", "b"])!;
    for (const { dx, dy } of DELTAS) {
      expect(clampGroupDeltaByBounds(bounds, DESIGN, dx, dy)).toEqual(
        clampGroupDeltaBySelection(PANES, ["a", "b"], dx, dy, DESIGN)
      );
    }
  });

  it("两种形态都夹到画幅边界（左上贴边 / 右下贴边）", () => {
    const bounds = selectionBounds(PANES, ["a", "b"])!;
    // 选区包围盒 x=100..700、y=100..350
    expect(clampGroupDeltaByBounds(bounds, DESIGN, -500, -500)).toEqual({
      dx: -100,
      dy: -100
    });
    expect(clampGroupDeltaByBounds(bounds, DESIGN, 5000, 5000)).toEqual({
      dx: DESIGN.design_w - 700,
      dy: DESIGN.design_h - 350
    });
    expect(
      clampGroupDeltaBySelection(PANES, ["a", "b"], -500, -500, DESIGN)
    ).toEqual(clampGroupDeltaByBounds(bounds, DESIGN, -500, -500));
  });

  it("手势起手快照的 bounds 与该选区现算的 bounds 同源", () => {
    const snapshot = groupSnapshot(PANES, ["a", "b"]);
    expect(snapshot.bounds).toEqual(selectionBounds(PANES, ["a", "b"]));
    expect(clampGroupDeltaByBounds(snapshot.bounds, DESIGN, 5000, 0).dx).toBe(
      DESIGN.design_w - 700
    );
  });

  it("空选区：选区形态原样返回位移；空包围盒按整幅可用", () => {
    expect(clampGroupDeltaBySelection(PANES, [], 40, -30, DESIGN)).toEqual({
      dx: 40,
      dy: -30
    });
    // 空选区时 freeBoardGeometry 用 {0,0,0,0} 兜底：位移被夹在画幅内
    const clamped = clampGroupDeltaByBounds(
      { x: 0, y: 0, w: 0, h: 0 },
      DESIGN,
      -40,
      5000
    );
    // 边界在 0 上时夹取结果为 -0（与 0 等价，位移相加后无差）
    expect(Math.abs(clamped.dx)).toBe(0);
    expect(clamped.dy).toBe(DESIGN.design_h);
  });

  it("核心函数对阈值内位移不做改动", () => {
    const bounds = { x: 100, y: 100, w: 600, h: 250 };
    expect(clampDeltaToDesign(bounds, DESIGN, 40, -30)).toEqual({
      dx: 40,
      dy: -30
    });
  });
});
