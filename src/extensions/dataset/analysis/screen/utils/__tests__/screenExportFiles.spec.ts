import { describe, expect, it } from "vitest";

import { collectScreenTiles } from "../screenExportFiles";

/**
 * 快照长图的内容收集口径：
 * - 轮播模式：图表取位图，数字 / 指标卡取展示值文本（此前被整块丢掉）；
 * - 画布模式：按可见窗格声明顺序取内容，窗格未提供 renderTiles 时回落逐卡位图。
 */

const image = { blob: new Blob(["png"]), extension: "png" } as const;

describe("collectScreenTiles 快照内容收集", () => {
  it("轮播模式：指标卡带展示值文本，图表带位图", async () => {
    const { tiles, total } = await collectScreenTiles({
      isCanvas: false,
      currentCards: [
        { id: "a", title: "用户总数", chart_type: "metric" },
        { id: "b", title: "用户增长趋势", chart_type: "line" }
      ],
      cardRefs: {
        a: { renderImage: async () => null, snapshotValue: () => "1024" },
        b: { renderImage: async () => image }
      },
      paneRefs: {},
      layoutPanes: []
    });

    expect(total).toBe(2);
    expect(tiles[0]).toMatchObject({
      title: "用户总数",
      image: null,
      text: "1024",
      textKind: "value"
    });
    expect(tiles[1].title).toBe("用户增长趋势");
    expect(tiles[1].image).toBe(image);
  });

  it("轮播模式：图表渲染失败保留占位卡（计数用于页眉降级说明）", async () => {
    const { tiles } = await collectScreenTiles({
      isCanvas: false,
      currentCards: [{ id: "a", title: "失败卡", chart_type: "bar" }],
      cardRefs: { a: { renderImage: async () => null } },
      paneRefs: {},
      layoutPanes: []
    });

    expect(tiles).toHaveLength(1);
    expect(tiles[0].image).toBeNull();
    expect(tiles[0].text).toBeUndefined();
  });

  it("画布模式：按窗格顺序收集，未提供 renderTiles 时回落位图", async () => {
    const { tiles } = await collectScreenTiles({
      isCanvas: true,
      currentCards: [],
      cardRefs: {},
      paneRefs: {
        p1: {
          renderImages: async () => [],
          renderTiles: async () => [
            { title: "用户总数", image: null, text: "12", textKind: "value" }
          ]
        },
        p2: { renderImages: async () => [{ title: "窗格二", image }] }
      },
      layoutPanes: [{ pk: "p1" }, { pk: "p2" }]
    });

    expect(tiles.map(tile => tile.title)).toEqual(["用户总数", "窗格二"]);
    expect(tiles[0].text).toBe("12");
    expect(tiles[1].image).toBe(image);
  });

  it("画布模式：未挂载 / 不可见窗格跳过，不产生空卡", async () => {
    const { tiles } = await collectScreenTiles({
      isCanvas: true,
      currentCards: [],
      cardRefs: {},
      paneRefs: {},
      layoutPanes: [{ pk: "missing" }]
    });

    expect(tiles).toEqual([]);
  });
});
