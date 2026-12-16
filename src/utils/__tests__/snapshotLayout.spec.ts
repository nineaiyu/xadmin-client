import { describe, expect, it } from "vitest";

import { layoutFlowTiles } from "@/utils/snapshotLayout";
import {
  WATERMARK_GRID,
  layoutFlowTiles as layoutFlowTilesFromComposite
} from "@/utils/snapshotComposite";

/**
 * 抽出的布局纯函数（文本卡高度估算 + flow 盒位）细则；入口模块的 re-export
 * 与绘制链路的行为不变性另在此守护（调用方仍从 snapshotComposite 取导出）。
 */

describe("snapshotLayout 文本卡高度估算", () => {
  it("正文卡宽度越窄行数越多，高度随之增高（内容不被裁掉）", () => {
    const text = "字".repeat(100);
    const wide = layoutFlowTiles(
      [{ title: "说明", aspect: null, text, textKind: "body" }],
      1080
    );
    const narrow = layoutFlowTiles(
      [{ title: "说明", aspect: null, text, textKind: "body" }],
      200
    );
    // 宽画布下被最小高度兜住
    expect(wide.boxes[0].height).toBe(34 + 160);
    expect(narrow.boxes[0].height).toBeGreaterThan(wide.boxes[0].height);
    // 窄画布：usable 168 / 字符宽 14 → 每行 12 字；100 字 → 9 行
    expect(narrow.boxes[0].height).toBe(34 + (9 * 22 + 32));
  });

  it("换行符按段落折行：多段短文本高于同字数的连续文本", () => {
    const paragraphs = Array.from({ length: 10 }, () => "ab").join("\n");
    const continuous = "ab".repeat(10);
    const multiline = layoutFlowTiles(
      [{ title: "说明", aspect: null, text: paragraphs, textKind: "body" }],
      100
    );
    const single = layoutFlowTiles(
      [{ title: "说明", aspect: null, text: continuous, textKind: "body" }],
      100
    );
    // 每段至少占一行：10 段 → 10 行
    expect(multiline.boxes[0].height).toBe(34 + (10 * 22 + 32));
    expect(multiline.boxes[0].height).toBeGreaterThan(single.boxes[0].height);
  });

  it("极窄画布不产生零或负宽度：仍按最小高度兜底", () => {
    const { boxes } = layoutFlowTiles(
      [{ title: "说明", aspect: null, text: "短文本", textKind: "body" }],
      10
    );
    expect(boxes[0].height).toBe(34 + 160);
  });

  it("有图卡优先按宽高比换算，忽略文本高度", () => {
    const { boxes } = layoutFlowTiles(
      [{ title: "带文本的图", aspect: 2, text: "字".repeat(400) }],
      1080
    );
    expect(boxes[0].height).toBe(34 + 540);
  });
});

describe("snapshotComposite 导出面", () => {
  it("布局函数与水印参数仍从入口模块可取到（与拆分前同一实现）", () => {
    expect(layoutFlowTilesFromComposite).toBe(layoutFlowTiles);
    expect(WATERMARK_GRID.alpha).toBeLessThanOrEqual(0.06);
  });
});
