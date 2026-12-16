<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import {
  APPROVE_TYPES,
  ASSIGNEE_TYPES,
  CONDITION_OPS,
  NODE_TYPES,
  TIMEOUT_ACTIONS,
  conditionOpLabel,
  type FieldRow,
  type NodeRow
} from "./flowConfig";
import { NodeAssigneeValueCell, NodeCcUsersCell } from "./flowNodesCells";
import { useFlowNodesEditor } from "./utils/useFlowNodesEditor";

/**
 * 审批节点编辑表格（顺序 + 策略 OR/AND/RATIO + 审批人解析 + 节点条件 + 出口路由 +
 * 超时）；就地编辑父组件传入的行数组。审批人/抄送人单元格见 flowNodesCells.tsx，
 * 节点操作与路由弹层见 utils/useFlowNodesEditor.ts。
 */
defineProps<{ nodes: NodeRow[]; fields?: FieldRow[] }>();

const { t } = useI18n();
const { addNode, removeNode, moveNode, openRouteEditor } = useFlowNodesEditor();
</script>
<template>
  <div>
    <!-- 单根包裹：父组件用 v-show 切换列表/画布，多根组件上运行时指令（v-show）不生效并告警 -->
    <DataTable
      :data="nodes"
      size="small"
      border
      class="nodes-table"
      :label="t('systemApprovalFlow.nodesTitle')"
    >
      <el-table-column
        type="index"
        width="50"
        :label="t('systemApprovalFlow.nodeOrder')"
      />
      <el-table-column :label="t('systemApprovalFlow.nodeName')" width="130">
        <template #default="{ row }">
          <el-input
            v-model="row.name"
            size="small"
            :aria-label="t('systemApprovalFlow.nodeName')"
          />
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.nodeType')" width="120">
        <template #default="{ row }">
          <el-select
            v-model="row.node_type"
            size="small"
            :aria-label="t('systemApprovalFlow.nodeType')"
          >
            <el-option
              v-for="type in NODE_TYPES"
              :key="type"
              :label="
                t(`systemApprovalFlow.nodeType_${type}`, { defaultValue: type })
              "
              :value="type"
            />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.approveType')" width="110">
        <template #default="{ row }">
          <el-select
            v-if="row.node_type === 'approval'"
            v-model="row.approve_type"
            size="small"
            :aria-label="t('systemApprovalFlow.approveType')"
          >
            <el-option
              v-for="type in APPROVE_TYPES"
              :key="type"
              :label="
                t(`systemApprovalFlow.approveType${type}`, {
                  defaultValue: type
                })
              "
              :value="type"
            />
          </el-select>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        v-if="
          nodes.some(
            node =>
              node.node_type === 'approval' && node.approve_type === 'RATIO'
          )
        "
        :label="t('systemApprovalFlow.approveRatio')"
        width="110"
      >
        <template #default="{ row }">
          <el-input-number
            v-if="row.approve_type === 'RATIO'"
            v-model="row.approve_ratio"
            size="small"
            :min="1"
            :max="100"
            :aria-label="t('systemApprovalFlow.approveRatio')"
            controls-position="right"
          />
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.assigneeType')"
        width="130"
      >
        <template #default="{ row }">
          <el-select
            v-if="row.node_type === 'approval'"
            v-model="row.assignee_type"
            size="small"
            :aria-label="t('systemApprovalFlow.assigneeType')"
          >
            <el-option
              v-for="type in ASSIGNEE_TYPES"
              :key="type"
              :label="t(`systemApprovalFlow.assigneeType_${type}`)"
              :value="type"
            />
          </el-select>
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.assigneeValue')"
        min-width="150"
      >
        <template #default="{ row, $index }">
          <NodeAssigneeValueCell
            :row="row as NodeRow"
            :nodes="nodes"
            :index="$index"
            :fields="fields"
          />
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.ccUsers')" min-width="150">
        <template #default="{ row }">
          <NodeCcUsersCell :row="row as NodeRow" />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.conditionField')"
        width="120"
      >
        <template #default="{ row }">
          <el-input
            v-model="row.condition_field"
            size="small"
            :disabled="row.node_type !== 'approval'"
            :placeholder="
              row.node_type === 'approval'
                ? t('systemApprovalFlow.conditionFieldTip')
                : '—'
            "
            :aria-label="t('systemApprovalFlow.conditionField')"
          />
        </template>
      </el-table-column>
      <el-table-column :label="t('systemApprovalFlow.conditionOp')" width="120">
        <template #default="{ row }">
          <el-select
            v-model="row.condition_op"
            size="small"
            :disabled="row.node_type !== 'approval' || !row.condition_field"
            :aria-label="t('systemApprovalFlow.conditionOp')"
          >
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
        width="120"
      >
        <template #default="{ row }">
          <el-input
            v-model="row.condition_value"
            :aria-label="t('systemApprovalFlow.conditionValue')"
            size="small"
            :disabled="
              row.node_type !== 'approval' ||
              !row.condition_field ||
              ['is_empty', 'not_empty'].includes(row.condition_op)
            "
          />
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.timeoutHours')"
        width="110"
      >
        <template #default="{ row }">
          <el-input-number
            v-if="row.node_type === 'approval'"
            v-model="row.timeout_hours"
            size="small"
            :min="0"
            :aria-label="t('systemApprovalFlow.timeoutHours')"
            controls-position="right"
          />
          <span v-else>—</span>
        </template>
      </el-table-column>
      <el-table-column
        :label="t('systemApprovalFlow.timeoutAction')"
        width="130"
      >
        <template #default="{ row }">
          <span v-if="row.node_type !== 'approval'">—</span>
          <!-- 超时自动动作：仅在配置了超时小时数时生效（否则仅提醒） -->
          <el-select
            v-else-if="Number(row.timeout_hours) > 0"
            v-model="row.timeout_action"
            :aria-label="t('systemApprovalFlow.timeoutAction')"
            size="small"
          >
            <el-option
              v-for="action in TIMEOUT_ACTIONS"
              :key="action"
              :label="
                t(`systemApprovalFlow.timeoutAction_${action}`, {
                  defaultValue: action
                })
              "
              :value="action"
            />
          </el-select>
          <span v-else class="text-xs text-(--el-text-color-secondary)">
            {{ t("systemApprovalFlow.timeoutActionHint") }}
          </span>
        </template>
      </el-table-column>
      <el-table-column width="210" align="center">
        <template #header>
          <el-button link type="primary" size="small" @click="addNode(nodes)">
            {{ t("systemApprovalFlow.addNode") }}
          </el-button>
        </template>
        <template #default="{ $index }">
          <el-button
            link
            type="primary"
            size="small"
            :aria-label="t('systemApprovalFlow.routes')"
            @click="openRouteEditor(nodes, $index)"
          >
            {{ t("systemApprovalFlow.routes") }}
          </el-button>
          <el-button
            link
            size="small"
            :disabled="$index === 0"
            :aria-label="t('systemApprovalFlow.moveUp')"
            @click="moveNode(nodes, $index, -1)"
          >
            ↑
          </el-button>
          <el-button
            link
            size="small"
            :disabled="$index === nodes.length - 1"
            :aria-label="t('systemApprovalFlow.moveDown')"
            @click="moveNode(nodes, $index, 1)"
          >
            ↓
          </el-button>
          <el-button
            link
            type="danger"
            size="small"
            :aria-label="t('buttons.delete')"
            @click="removeNode(nodes, $index)"
          >
            {{ t("buttons.delete") }}
          </el-button>
        </template>
      </el-table-column>
    </DataTable>
  </div>
</template>

<style lang="scss" scoped>
.nodes-table {
  :deep(.el-input-number) {
    width: 100%;
  }
}
</style>
