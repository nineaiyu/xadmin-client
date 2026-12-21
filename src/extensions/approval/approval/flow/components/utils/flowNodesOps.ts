/**
 * 审批节点编辑表格的纯逻辑（审批人取值归一 / 节点增删移动 / 路由弹层初值）。
 *
 * 自 FlowNodesEditor.vue 抽出（行数门禁）：不含 Vue 运行时依赖，弹层与确认框的接线
 * 见同目录 useFlowNodesEditor.ts。
 */
import { joinValues } from "@/extensions/approval/approval/utils/assigneeValues";
import {
  ASSIGNEE_TYPES,
  createEmptyNode,
  remapRouteTargets,
  type NodeRow
} from "../flowConfig";

export type ApproverType = "user" | "role" | "post";

/** 审批人选择器接管的三类取值（leader / select / field 各走专属控件） */
export function isApproverType(type: string): type is ApproverType {
  return type === "user" || type === "role" || type === "post";
}

/** 兜底分支不会走到，仅用于取到收窄后的 type */
export function approverTypeOf(type: string): ApproverType {
  return isApproverType(type) ? type : "role";
}

/** 审批人值占位符 i18n key：类型缺失/非法时回退 role，避免拼出 assigneeHint_undefined */
export function assigneeHint(type: string): string {
  const fallback = ASSIGNEE_TYPES.includes(type) ? type : "role";
  return `systemApprovalFlow.assigneeHint_${fallback}`;
}

/** 审批人值回写：事件载荷是宽联合、el-table 的 row 不是具体类型，统一按行号写回 */
export function writeAssigneeValue(
  nodes: NodeRow[],
  index: number,
  value: unknown
): void {
  const node = nodes[index];
  if (node) node.assignee_value = joinValues(value);
}

/** 节点级抄送人：用户名数组，保持原数组载荷 */
export function writeCcUsers(
  row: { cc_users?: string[] },
  value: unknown
): void {
  row.cc_users = (Array.isArray(value) ? value : []).map(String);
}

/** 追加一个空节点 */
export function appendNode(nodes: NodeRow[]): void {
  nodes.push(createEmptyNode());
}

/** 删除节点；出口路由 target 是节点 order，删后必须重映射/丢弃，否则跳到错误节点 */
export function deleteNodeAt(nodes: NodeRow[], index: number): void {
  const snapshot = nodes.slice();
  nodes.splice(index, 1);
  remapRouteTargets(nodes, snapshot);
}

/** 上移 / 下移（越界直接忽略）；交换后同样重映射出口路由 */
export function moveNodeAt(
  nodes: NodeRow[],
  index: number,
  offset: number
): void {
  const target = index + offset;
  if (target < 0 || target >= nodes.length) return;
  const snapshot = nodes.slice();
  [nodes[index], nodes[target]] = [nodes[target], nodes[index]];
  remapRouteTargets(nodes, snapshot);
}

/** 路由编辑弹层的初值：路由副本（取消编辑不污染节点）+ 节点序号 → 名称选项 */
export function buildRouteEditorContext(nodes: NodeRow[], index: number) {
  return {
    order: index + 1,
    count: nodes.length,
    nodeOptions: nodes.map((node, position) => ({
      order: position + 1,
      name: node.name
    })),
    routes: (nodes[index].routes || []).map(route => ({
      condition: { ...(route.condition || {}) },
      target: Number(route.target)
    })),
    allowUnconditional: nodes[index].node_type === "fork"
  };
}
