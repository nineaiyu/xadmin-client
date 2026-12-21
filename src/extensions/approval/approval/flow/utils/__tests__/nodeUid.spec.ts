import { describe, expect, it } from "vitest";
import { applyCanvasLayout, canvasIdByOrder, nodeUidOf } from "../nodeUid";
import { createEmptyNode } from "../../components/flowConfig";

const node = (name: string) => ({ ...createEmptyNode(), name });

/** 模拟画布几何：每行按 uid 记录自己的坐标（值互不相同，便于发现串位写错行） */
const layoutOf = (
  rows: ReturnType<typeof node>[],
  offset: number
): Array<{ id: string; position: { x: number; y: number } }> =>
  rows.map((row, index) => ({
    id: nodeUidOf(row),
    position: { x: offset * 100 + index, y: offset * 100 + index }
  }));

describe("nodeUidOf", () => {
  it("同一节点行始终同一 uid，不同行互不相同", () => {
    const first = node("初审");
    const second = node("复审");
    expect(nodeUidOf(first)).toBe(nodeUidOf(first));
    expect(nodeUidOf(first)).not.toBe(nodeUidOf(second));
  });

  it("改节点名不影响 uid（uid 只认行对象）", () => {
    const row = node("初审");
    const uid = nodeUidOf(row);
    row.name = "改名后的节点";
    expect(nodeUidOf(row)).toBe(uid);
  });
});

describe("canvasIdByOrder", () => {
  it("order 按当前数组位置换算，uid 跟着节点走（上移后不是按旧槽位）", () => {
    const first = node("初审");
    const second = node("复审");
    const rows = [first, second];

    const before = canvasIdByOrder(rows);
    expect(before.get(1)).toBe(nodeUidOf(first));
    expect(before.get(2)).toBe(nodeUidOf(second));

    // 列表模式「上移」：交换数组元素（行对象引用不变）
    [rows[0], rows[1]] = [rows[1], rows[0]];
    const after = canvasIdByOrder(rows);
    expect(after.get(1)).toBe(nodeUidOf(second));
    expect(after.get(2)).toBe(nodeUidOf(first));
  });
});

describe("applyCanvasLayout", () => {
  it("按 uid 回写坐标，不受节点顺序影响", () => {
    const first = node("初审");
    const second = node("复审");
    const positions = layoutOf([first, second], 1);

    applyCanvasLayout([second, first], positions);

    expect(first.layout).toEqual({ x: 100, y: 100 });
    expect(second.layout).toEqual({ x: 101, y: 101 });
  });

  it("删节点后残留几何不写到占用其下标的相邻节点", () => {
    const first = node("初审");
    const second = node("复审");
    const third = node("终审");
    const rows = [first, second, third];
    // 画布上的几何是删除前的现场：三行各自一份坐标
    const positions = layoutOf(rows, 1);

    // 列表模式：删除首节点，后续节点整体前移一个下标
    rows.splice(0, 1);
    applyCanvasLayout(rows, positions);

    expect(first.layout).toEqual({});
    // second/third 保有自己的坐标，而不是首节点的 (100,100)
    expect(second.layout).toEqual({ x: 101, y: 101 });
    expect(third.layout).toEqual({ x: 102, y: 102 });
  });

  it("画布里已不存在的节点 id 直接跳过，不改任何行", () => {
    const first = node("初审");
    const rows = [first];
    applyCanvasLayout(rows, [{ id: "node-deleted", position: { x: 9, y: 9 } }]);
    expect(first.layout).toEqual({});
  });

  it("坐标四舍五入为整数", () => {
    const row = node("初审");
    applyCanvasLayout(
      [row],
      [{ id: nodeUidOf(row), position: { x: 12.4, y: 7.6 } }]
    );
    expect(row.layout).toEqual({ x: 12, y: 8 });
  });

  it("uid 不落到节点行上：保存载荷保持原有节点结构", () => {
    const row = node("初审");
    const keysBefore = Object.keys(row).sort();
    const uid = nodeUidOf(row);
    canvasIdByOrder([row]);
    applyCanvasLayout([row], [{ id: uid, position: { x: 1, y: 2 } }]);

    expect(Object.keys(row).sort()).toEqual(keysBefore);
    expect(JSON.stringify(row)).not.toContain(uid);
  });
});
