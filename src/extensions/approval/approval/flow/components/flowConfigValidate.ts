/**
 * 流程定义配置的校验与条件值解析（回显/提交转换、出口路由合法性、保存前整体校验），
 * 由 flowConfig.ts 门面再导出，外部引用路径不变。
 */
import type { NodeRow } from "./flowConfigTypes";

/** 数值比较运算符：条件值必须可转数值（引擎对转换失败按不命中跳节点，保存期拦截） */
const NUMERIC_OPS = ["gt", "gte", "lt", "lte"];

/** 条件值回显：数组拼接为逗号分隔文本（保存时按运算符反向解析） */
export function formatConditionValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return Array.isArray(value) ? value.join(",") : String(value);
}

/** 条件值提交：in/not_in 拆数组；比较运算符转数值（失败保留原串） */
export function parseConditionValue(op: string, raw: string): unknown {
  const text = raw.trim();
  if (op === "in" || op === "not_in") {
    return text
      ? text
          .split(",")
          .map(item => item.trim())
          .filter(Boolean)
      : [];
  }
  if (["gt", "gte", "lt", "lte"].includes(op) && text !== "") {
    const num = Number(text);
    return Number.isNaN(num) ? text : num;
  }
  return text;
}

/** 分支目标是否合法：必须指向当前节点之后的节点（服务端同口径，禁止自环/回跳）。 */
export function isValidRouteTarget(
  target: number,
  order: number,
  count: number
): boolean {
  return Number.isInteger(target) && target > order && target <= count;
}

/**
 * 节点重排 / 删除后重映射出口路由 target（target 语义是「目标节点当前 order」）。
 *
 * ``previousOrder`` 是变更前的节点引用快照：按旧 order 找到目标节点，再换算成它的
 * 新 order；目标已被删除、形成自环或变成回跳时丢弃该路由（保留会指向错误节点或死循环）。
 */
export function remapRouteTargets(
  nodes: NodeRow[],
  previousOrder: NodeRow[]
): void {
  for (const node of nodes) {
    const selfOrder = nodes.indexOf(node) + 1;
    node.routes = (node.routes || []).flatMap(route => {
      const targetNode = previousOrder[Number(route.target) - 1];
      if (!targetNode) return [];
      const newTarget = nodes.indexOf(targetNode) + 1;
      if (!isValidRouteTarget(newTarget, selfOrder, nodes.length)) return [];
      return [{ ...route, target: newTarget }];
    });
  }
}

/** 数值运算符的条件值是否可转数值（空串同样不合格）；in/not_in 为字符串集合比较，不在此列 */
export function isNumericConditionValue(op: string, raw: string): boolean {
  if (!NUMERIC_OPS.includes(op)) return true;
  const text = raw.trim();
  return text !== "" && !Number.isNaN(Number(text));
}

/** 保存前校验：返回首个错误的 i18n key，全部通过返回 null */
export function validateFlowConfig(
  basic: { name: string; code: string },
  nodes: NodeRow[]
): string | null {
  if (!basic.name.trim() || !basic.code.trim()) {
    return "systemApprovalFlow.nameAndCodeRequired";
  }
  if (!nodes.length) {
    return "systemApprovalFlow.nodeRequired";
  }
  const emptyNode = nodes.find(node => !node.name.trim());
  if (emptyNode) {
    return "systemApprovalFlow.nodeNameRequired";
  }
  const badRatio = nodes.find(
    node =>
      node.approve_type === "RATIO" &&
      !(node.approve_ratio >= 1 && node.approve_ratio <= 100)
  );
  if (badRatio) {
    return "systemApprovalFlow.ratioRangeRequired";
  }
  // 审批人必填（leader 由申请人部门负责人解析、select 由发起人选择，无需填写）：
  // 缺值时保存会拿到后端 400，前端先行拦截给出可读提示
  const missingAssignee = nodes.find(
    node =>
      node.node_type === "approval" &&
      ["role", "user", "field", "post"].includes(node.assignee_type) &&
      !node.assignee_value.trim()
  );
  if (missingAssignee) {
    return "systemApprovalFlow.assigneeValueRequired";
  }
  // 并行网关：至少两条分支；且其后必须存在汇聚节点（服务端做完整结构校验）
  const forkIndex = nodes.findIndex(node => node.node_type === "fork");
  if (forkIndex >= 0) {
    const fork = nodes[forkIndex];
    if ((fork.routes || []).length < 2) {
      return "systemApprovalFlow.forkRoutesRequired";
    }
    const hasJoin = nodes
      .slice(forkIndex + 1)
      .some(node => node.node_type === "join");
    if (!hasJoin) {
      return "systemApprovalFlow.forkJoinRequired";
    }
  }
  // 数值条件的值必须可转数值（节点条件与出口路由同口径）：转换失败在引擎里
  // 一律按不命中处理，节点被静默跳过、流程走向改变且无告警
  const badNumeric = nodes.find(
    node =>
      (node.condition_field.trim() &&
        !isNumericConditionValue(node.condition_op, node.condition_value)) ||
      (node.routes || []).some(
        route =>
          route.condition?.field?.trim() &&
          !isNumericConditionValue(
            route.condition?.op || "eq",
            String(route.condition?.value ?? "")
          )
      )
  );
  if (badNumeric) {
    return "systemApprovalFlow.conditionValueNumericRequired";
  }
  return null;
}
