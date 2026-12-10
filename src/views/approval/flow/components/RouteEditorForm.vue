<script lang="ts" setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import DataTable from "@/components/DataTable";
import {
  CONDITION_OPS,
  conditionOpLabel,
  isValidRouteTarget,
  type RouteItem
} from "./flowConfig";

/**
 * 节点出口路由编辑（弹窗体系收敛到 ReDialog 的 content 组件形态）。
 *
 * 纯本地 state 编辑：组件持有 routes 副本，确认时由页面把过滤后的 routes 回写到节点
 * （自环 / 越界 target 过滤口径与原实现一致）；未填条件字段的残缺行同样忽略并提示
 * （服务端要求条件必须带 field，残缺行会导致整份保存 400，提前在确认时收口）。
 */
defineOptions({ name: "FlowRouteEditorForm" });

const props = defineProps<{
  /** 当前节点序号（1-based）与全部节点数：约束 target 范围与自环 */
  order: number;
  count: number;
  /** 节点序号 → 名称：目标下拉展示「N. 名称」，避免只看到序号选错 */
  nodeOptions?: Array<{ order: number; name?: string }>;
  /** 路由副本（编辑中不影响节点，确认后由页面回写） */
  routes: RouteItem[];
  /** 并行网关分支：允许留空条件（恒开启该分支）；普通出口路由仍要求条件字段 */
  allowUnconditional?: boolean;
}>();

const { t } = useI18n();
// 数组层拷贝：ref(props.routes) 只持有同一数组引用，push/splice 会原地污染
// props（「取消编辑」无法回滚到打开时快照）；元素为标量字段，浅拷贝即隔离
const routes = ref<RouteItem[]>([...props.routes]);

/** 目标节点展示名：序号 + 节点名（未命名时只显示序号） */
const targetLabel = (order: number) => {
  const name = props.nodeOptions?.find(item => item.order === order)?.name;
  return name
    ? `${t("systemApprovalFlow.nodeOrder")} ${order} · ${name}`
    : `${t("systemApprovalFlow.nodeOrder")} ${order}`;
};

const addRoute = () => {
  // 末节点没有可指向的后续节点：按钮已禁用，这里兜底不再追加
  if (props.order >= props.count) return;
  routes.value.push({
    condition: { field: "", op: "eq", value: "" },
    target: props.order + 1
  });
};

/**
 * 过滤自环 / 回跳 / 越界 target；普通出口路由还要求条件字段（残缺行忽略并提示）。
 * 并行网关的分支允许留空条件：未填字段即恒开启该分支（condition 归一为 {}）。
 */
const getRoutes = (): RouteItem[] => {
  const valid = routes.value.filter(route => {
    if (!isValidRouteTarget(route.target, props.order, props.count)) {
      return false;
    }
    if (props.allowUnconditional) return true;
    return !!(route.condition?.field ?? "").trim();
  });
  if (valid.length !== routes.value.length) {
    message(t("systemApprovalFlow.routeInvalidDropped"), { type: "warning" });
  }
  const normalized = valid.map(route => ({
    ...route,
    condition: (route.condition?.field ?? "").trim() ? route.condition : {}
  }));
  // 并行分支按 target 升序提交（服务端分支区间按升序定义）；普通出口路由保持
  // 数组顺序即求值优先级，不排序
  return props.allowUnconditional
    ? normalized.sort((a, b) => a.target - b.target)
    : normalized;
};

defineExpose({ getRoutes });
</script>

<template>
  <div>
    <el-alert
      :closable="false"
      type="info"
      :title="
        t(
          allowUnconditional
            ? 'systemApprovalFlow.routesTipFork'
            : 'systemApprovalFlow.routesTip'
        )
      "
      class="mb-3"
    />
    <DataTable
      :data="routes"
      size="small"
      border
      :label="t('systemApprovalFlow.routesTitle')"
    >
      <el-table-column
        :label="t('systemApprovalFlow.conditionField')"
        width="150"
      >
        <template #default="{ row }">
          <el-input v-model="row.condition.field" size="small" />
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.conditionOp')" width="120">
        <template #default="{ row }">
          <el-select v-model="row.condition.op" size="small">
            <el-option
              v-for="op in CONDITION_OPS"
              :key="op"
              :label="conditionOpLabel(op, t)"
              :value="op"
            />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.conditionValue')"
        width="150"
      >
        <template #default="{ row }">
          <el-input v-model="row.condition.value" size="small" />
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.routeTarget')">
        <template #default="{ row, $index }">
          <el-select v-model="row.target" size="small" class="w-45!">
            <el-option
              v-for="nodeOrder in count"
              :key="nodeOrder"
              :label="targetLabel(nodeOrder)"
              :value="nodeOrder"
              :disabled="nodeOrder <= props.order"
            />
          </el-select>
          <el-button
            link
            type="danger"
            size="small"
            class="ml-1"
            @click="routes.splice($index, 1)"
          >
            {{ t("buttons.delete") }}
          </el-button>
        </template>
      </el-table-column>
    </DataTable>
    <el-button
      link
      type="primary"
      size="small"
      class="mt-2"
      :disabled="order >= count"
      @click="addRoute()"
    >
      {{ t("systemApprovalFlow.addRoute") }}
    </el-button>
  </div>
</template>
