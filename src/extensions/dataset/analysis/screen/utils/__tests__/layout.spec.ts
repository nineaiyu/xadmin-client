import { describe, expect, it } from "vitest";
import type { ScreenLayoutPane } from "@/extensions/dataset/api/dataset/analysis";
import {
  CANVAS_PADDING,
  GRID_COLS,
  GRID_GAP_X,
  GRID_GAP_Y,
  GRID_MAX_ROWS,
  GRID_ROW_HEIGHT,
  MAX_PANES,
  PANE_DEFAULTS,
  canvasGridVars,
  isValidPaneEmbedUrl,
  paneBody,
  canPlace,
  cellFromOffset,
  clampBox,
  dropUnconfiguredMediaPanes,
  findSlot,
  genPaneId,
  isValidPaneImageUrl,
  normalizePanes,
  overlaps
} from "../layout";

const pane = (
  pk: string,
  box: { x: number; y: number; w: number; h: number },
  type: ScreenLayoutPane["type"] = "clock"
): ScreenLayoutPane => ({ pk, type, ...box });

describe("栅格几何口径", () => {
  it("边界相接不算重叠，部分/完全重叠都算", () => {
    expect(
      overlaps({ x: 0, y: 0, w: 6, h: 3 }, { x: 6, y: 0, w: 6, h: 3 })
    ).toBe(false);
    expect(
      overlaps({ x: 0, y: 0, w: 6, h: 3 }, { x: 5, y: 2, w: 6, h: 3 })
    ).toBe(true);
    expect(
      overlaps({ x: 0, y: 0, w: 6, h: 3 }, { x: 0, y: 0, w: 6, h: 3 })
    ).toBe(true);
  });

  it("clampBox 就地吸附到栅格内（越界不报错）", () => {
    expect(clampBox({ x: -3, y: -2, w: 6, h: 4 })).toEqual({
      x: 0,
      y: 0,
      w: 6,
      h: 4
    });
    expect(clampBox({ x: 10, y: 5, w: 6, h: 4 })).toEqual({
      x: 6,
      y: 5,
      w: 6,
      h: 4
    });
    // 宽度超过整行时收敛到整行
    expect(clampBox({ x: 0, y: 0, w: 30, h: 1 })).toEqual({
      x: 0,
      y: 0,
      w: GRID_COLS,
      h: 1
    });
    expect(clampBox({ x: 0, y: 100, w: 3, h: 10 })).toEqual({
      x: 0,
      y: GRID_MAX_ROWS - 10,
      w: 3,
      h: 10
    });
  });

  it("canPlace 忽略自身下标（移动窗格时不与自己冲突）", () => {
    const panes = [pane("a", { x: 0, y: 0, w: 6, h: 4 })];
    expect(canPlace(panes, { x: 2, y: 0, w: 6, h: 4 })).toBe(false);
    expect(canPlace(panes, { x: 2, y: 0, w: 6, h: 4 }, 0)).toBe(true);
  });

  it("findSlot 行优先找首个空位，画布占满返回 null", () => {
    const panes = [pane("a", { x: 0, y: 0, w: 12, h: 2 })];
    expect(findSlot(panes, 6, 4)).toEqual({ x: 0, y: 2, w: 6, h: 4 });

    const full = Array.from({ length: 12 }, (_, row) =>
      pane(`row-${row}`, { x: 0, y: row * 5, w: 12, h: 5 })
    );
    expect(findSlot(full, 6, 4)).toBeNull();
  });

  it("findSlot 放不下时按 clamp 后的尺寸找位（超宽收敛为整行）", () => {
    expect(findSlot([], 30, 1)).toEqual({ x: 0, y: 0, w: GRID_COLS, h: 1 });
  });

  it("cellFromOffset 把指针偏移换算为栅格下标并夹在范围内", () => {
    const metrics = { cellW: 100, cellH: 80, gapX: 16, gapY: 16 };
    expect(cellFromOffset(0, 0, metrics)).toEqual({ x: 0, y: 0 });
    // 第 2 格中心（100+16=116 步长）
    expect(cellFromOffset(120, 90, metrics)).toEqual({ x: 1, y: 1 });
    // 分界点 = 单元格尺寸 + gap 的一半（x：100+8=108，y：80+8=88）：之前归左/上，之后归右/下
    expect(cellFromOffset(107, 87, metrics)).toEqual({ x: 0, y: 0 });
    expect(cellFromOffset(108, 88, metrics)).toEqual({ x: 1, y: 1 });
    // 越界夹回
    expect(cellFromOffset(99999, 99999, metrics)).toEqual({
      x: GRID_COLS - 1,
      y: GRID_MAX_ROWS - 1
    });
    expect(cellFromOffset(-50, -50, metrics)).toEqual({ x: 0, y: 0 });
  });

  it("normalizePanes 只保留服务端声明键并按类型补默认值", () => {
    const panes: ScreenLayoutPane[] = [
      pane("d1", { x: 0, y: 0, w: 6, h: 4 }, "dashboard"),
      pane("t1", { x: 0, y: 4, w: 12, h: 2 }, "text"),
      pane("c1", { x: 0, y: 6, w: 3, h: 2 })
    ];
    panes[0].dashboard = "dash-1";
    const normalised = normalizePanes(panes);
    expect(normalised[0]).toEqual({
      pk: "d1",
      type: "dashboard",
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      dashboard: "dash-1"
    });
    expect(normalised[1]).toMatchObject({
      pk: "t1",
      type: "text",
      text: "",
      align: "left",
      size: 24
    });
    // clock 补默认字号（与投屏渲染口径一致）
    expect(normalised[2]).toEqual({
      pk: "c1",
      type: "clock",
      x: 0,
      y: 6,
      w: 3,
      h: 2,
      size: 40
    });
  });

  it("normalizePanes 指标卡：count 丢 value_field，sum 保留", () => {
    const metric: ScreenLayoutPane = {
      pk: "m1",
      type: "metric",
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      dataset: "ds-1",
      metric: "sum",
      value_field: "amount",
      title: "销售额"
    };
    expect(normalizePanes([metric])[0]).toEqual({
      pk: "m1",
      type: "metric",
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      dataset: "ds-1",
      metric: "sum",
      value_field: "amount",
      title: "销售额"
    });
    metric.metric = "count";
    expect(normalizePanes([metric])[0]).not.toHaveProperty("value_field");
    expect(normalizePanes([metric])[0]).toMatchObject({ metric: "count" });
  });

  it("normalizePanes 图片：补默认填充方式", () => {
    const image: ScreenLayoutPane = {
      pk: "i1",
      type: "image",
      x: 0,
      y: 0,
      w: 3,
      h: 3,
      url: "https://a.b/c.png"
    };
    expect(normalizePanes([image])[0]).toEqual({
      pk: "i1",
      type: "image",
      x: 0,
      y: 0,
      w: 3,
      h: 3,
      url: "https://a.b/c.png",
      fit: "cover"
    });
  });

  it("默认尺寸覆盖全部类型且都在栅格内", () => {
    Object.values(PANE_DEFAULTS).forEach(({ w, h }) => {
      expect(w).toBeGreaterThan(0);
      expect(w).toBeLessThanOrEqual(GRID_COLS);
      expect(h).toBeGreaterThan(0);
      expect(h).toBeLessThanOrEqual(GRID_MAX_ROWS);
    });
    expect(MAX_PANES).toBeGreaterThan(Object.keys(PANE_DEFAULTS).length);
  });

  it("genPaneId 生成稳定前缀的唯一标识", () => {
    const first = genPaneId();
    const second = genPaneId();
    expect(first.startsWith("pane-")).toBe(true);
    expect(first).not.toBe(second);
  });
});

describe("画布栅格常量单一来源", () => {
  it("canvasGridVars 由几何常量派生（样式与拖拽换算不会漂移）", () => {
    expect(canvasGridVars["--screen-grid-cols"]).toBe(String(GRID_COLS));
    expect(canvasGridVars["--screen-gap-x"]).toBe(`${GRID_GAP_X}px`);
    expect(canvasGridVars["--screen-gap-y"]).toBe(`${GRID_GAP_Y}px`);
    expect(canvasGridVars["--screen-row-height"]).toBe(`${GRID_ROW_HEIGHT}px`);
    expect(canvasGridVars["--screen-canvas-padding"]).toBe(
      `${CANVAS_PADDING}px`
    );
    // 行步长 = 行高 + 行距（拖拽纵步长与画布背景横线间距同源）
    expect(canvasGridVars["--screen-row-step"]).toBe(
      `${GRID_ROW_HEIGHT + GRID_GAP_Y}px`
    );
  });

  it("isValidPaneImageUrl：http(s) 与根相对路径合法，其余非法，空值视为未配置", () => {
    expect(isValidPaneImageUrl("https://a.b/c.png")).toBe(true);
    expect(isValidPaneImageUrl("http://a.b/c.png")).toBe(true);
    expect(isValidPaneImageUrl("/static/a.png")).toBe(true);
    expect(isValidPaneImageUrl("  /static/a.png  ")).toBe(true);
    expect(isValidPaneImageUrl("www.a.b/c.png")).toBe(false);
    expect(isValidPaneImageUrl("ftp://a.b/c.png")).toBe(false);
    expect(isValidPaneImageUrl("javascript:alert(1)")).toBe(false);
    // protocol-relative 地址按外站处理，与服务端口径一致地拒绝
    expect(isValidPaneImageUrl("//evil.com/x.png")).toBe(false);
    // 空值 = 尚未配置（画布有占位提示），不算非法
    expect(isValidPaneImageUrl("")).toBe(true);
    expect(isValidPaneImageUrl("   ")).toBe(true);
    expect(isValidPaneImageUrl(undefined)).toBe(true);
    expect(isValidPaneImageUrl(null)).toBe(true);
  });
});

describe("视频与自定义 HTML 窗格", () => {
  it("两类窗格都有栅格默认尺寸", () => {
    expect(PANE_DEFAULTS.video).toEqual({ w: 6, h: 4 });
    expect(PANE_DEFAULTS.html).toEqual({ w: 6, h: 4 });
  });

  it("只收 http(s) 绝对地址（自定义 HTML 比图片更严：不收站内相对路径）", () => {
    expect(isValidPaneEmbedUrl("https://a.com/embed")).toBe(true);
    expect(isValidPaneEmbedUrl("http://a.com/embed")).toBe(true);
    expect(isValidPaneEmbedUrl("")).toBe(true);
    for (const bad of ["/local/page", "//evil.com", "javascript:alert(1)"]) {
      expect(isValidPaneEmbedUrl(bad)).toBe(false);
    }
  });

  it("video 落库：缺省播放行为不下发，非缺省才写", () => {
    const pane = {
      pk: "v1",
      type: "video",
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      url: "https://a.com/c.mp4"
    } as ScreenLayoutPane;
    expect(paneBody(pane)).toEqual({
      pk: "v1",
      type: "video",
      url: "https://a.com/c.mp4"
    });
    expect(
      paneBody({
        ...pane,
        poster: "https://a.com/c.jpg",
        fit: "contain",
        muted: false,
        loop: false
      })
    ).toEqual({
      pk: "v1",
      type: "video",
      url: "https://a.com/c.mp4",
      poster: "https://a.com/c.jpg",
      fit: "contain",
      muted: false,
      loop: false
    });
  });

  it("html 落库：保留 url 与可选的快照封面", () => {
    const pane = {
      pk: "h1",
      type: "html",
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      url: "https://a.com/embed",
      cover: "/media/cover.png",
      fit: "cover"
    } as ScreenLayoutPane;
    expect(paneBody(pane)).toEqual({
      pk: "h1",
      type: "html",
      url: "https://a.com/embed",
      cover: "/media/cover.png"
    });
  });
});

describe("空 URL 媒体窗格保存预检", () => {
  it("未填地址的 image/video/html 被剔除，已填与非媒体窗格保留", () => {
    const panes = [
      pane("i1", { x: 0, y: 0, w: 3, h: 3 }, "image"),
      pane("i2", { x: 3, y: 0, w: 3, h: 3 }, "image"),
      pane("v1", { x: 0, y: 3, w: 6, h: 4 }, "video"),
      pane("v2", { x: 0, y: 7, w: 6, h: 4 }, "video"),
      pane("h1", { x: 0, y: 11, w: 6, h: 4 }, "html"),
      pane("h2", { x: 0, y: 15, w: 6, h: 4 }, "html"),
      pane("t1", { x: 0, y: 19, w: 6, h: 2 }, "text")
    ];
    panes[0].url = "/media/a.png";
    panes[1].url = "";
    panes[2].url = "https://cdn.example.com/a.mp4";
    panes[3].url = "  ";
    panes[4].url = "https://a.com/embed";
    panes[5].url = undefined;
    const { panes: kept, dropped } = dropUnconfiguredMediaPanes(panes);
    expect(kept.map(item => item.pk)).toEqual(["i1", "v1", "h1", "t1"]);
    expect(dropped).toBe(3);
  });

  it("全配齐或全非媒体窗格：原样返回、剔除数为 0", () => {
    const panes = [
      pane("t1", { x: 0, y: 0, w: 6, h: 2 }, "text"),
      pane("d1", { x: 0, y: 2, w: 6, h: 4 }, "dashboard")
    ];
    expect(dropUnconfiguredMediaPanes(panes)).toEqual({
      panes,
      dropped: 0
    });
  });
});
