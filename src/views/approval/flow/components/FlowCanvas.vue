<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { VueFlow, useVueFlow } from "@vue-flow/core";
import { Background } from "@vue-flow/background";
// vue-flow 必需样式：缺省时控制台告警且节点/边无默认主题样式
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import type { NodeRow } from "./flowConfig";
import {
  applyCanvasLayout,
  canvasIdByOrder,
  nodeUidOf
} from "../utils/nodeUid";

/**
 * 流程分支画布（@vue-flow）：
 * - 节点卡 = 审批节点（名称 + 审批人摘要），位置存 layout（拖动后经 syncLayout 回写）；
 * - 条件边 = 节点出口路由 routes（一条边一条 route，animated），线性默认推进不画边；
 * - 分支的增删改在列表模式的「分支」编辑器完成，画布负责可视化与布局，保持实现轻薄。
 */
const props = defineProps<{ nodes: NodeRow[] }>();

const { t, te } = useI18n();

/** 枚举转显名：与节点编辑器（FlowNodesEditor）同一套词条，未知值回退原值 */
const labelOf = (key: string, fallback: string) =>
  te(key) ? t(key) : fallback;

const approveTypeLabel = (row: NodeRow) =>
  row.approve_type === "RATIO"
    ? `${t("systemApprovalFlow.approveTypeRATIO")} ${row.approve_ratio ?? ""}%`
    : labelOf(
        `systemApprovalFlow.approveType${row.approve_type}`,
        row.approve_type
      );

const assigneeTypeLabel = (type: string) =>
  labelOf(`systemApprovalFlow.assigneeType_${type}`, type);

const nodeTypeLabel = (type: string) =>
  labelOf(`systemApprovalFlow.nodeType_${type}`, type);

const nodeMeta = (row: NodeRow) => {
  if (row.node_type === "fork") {
    return `${nodeTypeLabel("fork")} · ${(row.routes || []).length}`;
  }
  if (row.node_type === "join") {
    return nodeTypeLabel("join");
  }
  return `${approveTypeLabel(row)} · ${assigneeTypeLabel(row.assignee_type)}: ${
    row.assignee_value || "-"
  }`;
};

// 节点 id 用行对象的稳定 uid（不是数组下标）：增删/上移后画布几何不会串到相邻行
const flowNodes = computed(() =>
  props.nodes.map((row, index) => ({
    id: nodeUidOf(row),
    position: {
      x: row.layout?.x ?? (index % 2) * 260,
      y: row.layout?.y ?? Math.floor(index / 2) * 110
    },
    data: {
      label: `${index + 1}. ${row.name || t("systemApprovalFlow.nodeName")}`,
      meta: nodeMeta(row)
    }
  }))
);

const flowEdges = computed(() => {
  // 边端点同样按 uid 连接：route.target 是节点 order，先换算成该节点当前的 uid
  const idByOrder = canvasIdByOrder(props.nodes);
  const edges: Array<{
    id: string;
    source: string;
    target: string;
    label: string;
    animated: boolean;
  }> = [];
  props.nodes.forEach((row, index) => {
    const sourceId = idByOrder.get(index + 1);
    if (!sourceId) return;
    (row.routes || []).forEach((route, routeIndex) => {
      const targetId = idByOrder.get(Number(route.target));
      if (!targetId) return;
      const condition = route.condition || {};
      const summary = condition.field
        ? `${condition.field} ${condition.op} ${condition.value ?? ""}`
        : t("systemApprovalFlow.routeAlways");
      edges.push({
        id: `r-${index + 1}-${routeIndex}-${route.target}`,
        source: sourceId,
        target: targetId,
        label: summary,
        animated: true
      });
    });
  });
  // 并行汇聚边：分支区间（按 target 升序）的末节点 → 汇聚节点（虚线，非条件边）
  props.nodes.forEach((row, index) => {
    if (row.node_type !== "fork") return;
    const forkOrder = index + 1;
    const targets = (row.routes || [])
      .map(route => Number(route.target))
      .filter(target => Number.isInteger(target) && target > forkOrder)
      .sort((a, b) => a - b);
    if (!targets.length) return;
    const joinIndex = props.nodes.findIndex(
      (node, position) =>
        node.node_type === "join" && position + 1 > targets[targets.length - 1]
    );
    if (joinIndex < 0) return;
    const joinOrder = joinIndex + 1;
    const joinId = idByOrder.get(joinOrder);
    if (!joinId) return;
    targets.forEach((target, branchIndex) => {
      const end =
        branchIndex + 1 < targets.length ? targets[branchIndex + 1] : joinOrder;
      const lastOrder = end - 1;
      if (lastOrder < target) return;
      const sourceId = idByOrder.get(lastOrder);
      if (!sourceId) return;
      edges.push({
        id: `j-${forkOrder}-${branchIndex}-${joinOrder}`,
        source: sourceId,
        target: joinId,
        label: t("systemApprovalFlow.joinEdge"),
        animated: false
      });
    });
  });
  return edges;
});

// 拖动由 vue-flow 内部消化；保存前由父组件调 syncLayout 把坐标写回 NodeRow.layout
const { getNodes } = useVueFlow();

function syncLayout() {
  // 按 uid 匹配节点行：画布里残留的已删除节点不会把坐标写到同下标的相邻节点
  applyCanvasLayout(props.nodes, getNodes.value);
}

defineExpose({ syncLayout });
</script>

<template>
  <div class="h-120 w-full border border-(--el-border-color) rounded">
    <VueFlow :nodes="flowNodes" :edges="flowEdges" fit-view-on-init>
      <Background />
    </VueFlow>
  </div>
</template>

<style lang="scss" scoped>
:deep(.vue-flow__node) {
  font-size: var(--el-font-size-extra-small);
}
</style>
