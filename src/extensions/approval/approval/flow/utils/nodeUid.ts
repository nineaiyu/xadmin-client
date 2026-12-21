import type { NodeRow } from "../components/flowConfig";

/**
 * 画布节点的稳定标识：节点在列表模式增删/上下移后，节点的数组下标会变化，
 * 而画布（@vue-flow）以节点 id 作为几何状态的键——按下标生成 id 会让拖动坐标
 * 落到相邻节点上。这里按「节点行对象」记忆 uid（对象在增删/移动中保持同一引用），
 * 画布 id 与布局回写都按 uid 匹配；uid 只是编辑器内部标识，不进入保存载荷。
 */
const uidByRow = new WeakMap<NodeRow, string>();
let sequence = 0;

/** 取节点行的稳定 uid（首次取用时分配） */
export function nodeUidOf(row: NodeRow): string {
  let uid = uidByRow.get(row);
  if (!uid) {
    sequence += 1;
    uid = `node-${sequence}`;
    uidByRow.set(row, uid);
  }
  return uid;
}

/** 节点顺序（1 起）→ 画布 id：路由 / 汇聚边的 target 语义是 order，需换算成 uid */
export function canvasIdByOrder(nodes: NodeRow[]): Map<number, string> {
  const byOrder = new Map<number, string>();
  nodes.forEach((row, index) => byOrder.set(index + 1, nodeUidOf(row)));
  return byOrder;
}

/**
 * 画布坐标回写：按 uid 匹配节点行写 layout。
 * 已删除节点的残留几何、或 uid 已不在编辑态列表中的节点一律跳过，
 * 避免把坐标写到同下标的其他节点。
 */
export function applyCanvasLayout(
  nodes: NodeRow[],
  positions: Iterable<{ id: string; position: { x: number; y: number } }>
): void {
  const byUid = new Map<string, NodeRow>();
  nodes.forEach(row => byUid.set(nodeUidOf(row), row));
  for (const node of positions) {
    const row = byUid.get(node.id);
    if (!row) continue;
    row.layout = {
      x: Math.round(node.position.x),
      y: Math.round(node.position.y)
    };
  }
}
