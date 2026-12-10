<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { VueFlow, useVueFlow } from "@vue-flow/core";
import { Background } from "@vue-flow/background";
// vue-flow 必需样式：缺省时控制台告警且节点/边无默认主题样式
import "@vue-flow/core/dist/style.css";
import "@vue-flow/core/dist/theme-default.css";
import type { NodeRow } from "./flowConfig";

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

const flowNodes = computed(() =>
  props.nodes.map((row, index) => ({
    id: String(index + 1),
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
  const edges: Array<{
    id: string;
    source: string;
    target: string;
    label: string;
    animated: boolean;
  }> = [];
  props.nodes.forEach((row, index) => {
    (row.routes || []).forEach((route, routeIndex) => {
      const condition = route.condition || {};
      const summary = condition.field
        ? `${condition.field} ${condition.op} ${condition.value ?? ""}`
        : t("systemApprovalFlow.routeAlways");
      edges.push({
        id: `r-${index + 1}-${routeIndex}-${route.target}`,
        source: String(index + 1),
        target: String(route.target),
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
    targets.forEach((target, branchIndex) => {
      const end =
        branchIndex + 1 < targets.length ? targets[branchIndex + 1] : joinOrder;
      const lastOrder = end - 1;
      if (lastOrder < target) return;
      edges.push({
        id: `j-${forkOrder}-${branchIndex}-${joinOrder}`,
        source: String(lastOrder),
        target: String(joinOrder),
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
  getNodes.value.forEach(node => {
    const row = props.nodes[Number(node.id) - 1];
    if (row) {
      row.layout = {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y)
      };
    }
  });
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
