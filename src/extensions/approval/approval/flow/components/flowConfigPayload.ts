/**
 * 流程定义配置的编辑态转换与提交载荷装配（空节点 / 接口回显 / 表单字段与节点载荷），
 * 由 flowConfig.ts 门面再导出，外部引用路径不变。
 */
import {
  TIMEOUT_ACTIONS,
  type ApiNode,
  type FieldRow,
  type NodeRow
} from "./flowConfigTypes";
import {
  formatConditionValue,
  parseConditionValue
} from "./flowConfigValidate";

/**
 * 取选项类字段的原始值：接口把 choices 序列化为 {value,label}（LabeledChoiceField），
 * 下拉框需要的是标量 value（保存时同样提交标量，服务端两种形态都收）。
 */
export function pickValue(raw: unknown, fallback: string): string {
  if (
    raw &&
    typeof raw === "object" &&
    "value" in (raw as Record<string, unknown>)
  ) {
    const value = (raw as { value?: unknown }).value;
    return value === undefined || value === null ? fallback : String(value);
  }
  return raw ? String(raw) : fallback;
}

export function createEmptyNode(): NodeRow {
  return {
    name: "",
    node_type: "approval",
    approve_type: "OR",
    approve_ratio: 100,
    assignee_type: "role",
    assignee_value: "",
    condition_field: "",
    condition_op: "eq",
    condition_value: "",
    routes: [],
    layout: {},
    timeout_hours: 0,
    timeout_action: "none",
    cc_users: []
  };
}

/** 接口节点 → 编辑态行（含节点抄送人回显，避免保存时被清空） */
export function toNodeRow(node: ApiNode): NodeRow {
  return {
    name: node.name ?? "",
    node_type: pickValue(node.node_type, "approval"),
    approve_type: pickValue(node.approve_type, "OR"),
    approve_ratio: node.approve_ratio ?? 100,
    assignee_type: pickValue(node.assignee_type, "role"),
    assignee_value: node.assignee_value ?? "",
    condition_field: node.condition?.field ?? "",
    condition_op: node.condition?.op ?? "eq",
    condition_value: formatConditionValue(node.condition?.value),
    routes: (node.routes ?? []).map(route => ({
      condition: {
        field: route.condition?.field ?? "",
        op: route.condition?.op ?? "eq",
        value: route.condition?.value ?? ""
      },
      target: Number(route.target)
    })),
    layout: { ...(node.layout ?? {}) },
    timeout_hours: node.timeout_hours ?? 0,
    timeout_action: node.timeout_action ?? "none",
    cc_users: Array.isArray(node.cc_users)
      ? node.cc_users.map(item => String(item).trim()).filter(Boolean)
      : []
  };
}

/** 编辑态行模型 → 服务端载荷（表单字段 + 顺序化节点列表；baseUpdatedTime 为乐观锁基线） */
export function buildFormSchema(fields: FieldRow[]) {
  return fields
    .filter(field => field.key.trim())
    .map(field => {
      const optioned = ["select", "radio", "checkbox"].includes(field.type);
      const dict = (field.dict ?? "").trim();
      const options = field.options
        .split(",")
        .map(item => item.trim())
        .filter(Boolean);
      const item: Record<string, unknown> = {
        key: field.key.trim(),
        label: field.label.trim() || field.key.trim(),
        type: field.type,
        required: field.required
      };
      if (optioned && dict) {
        item.dict = dict;
      } else if (optioned) {
        item.options = options;
      }
      if ((field.placeholder ?? "").trim()) {
        item.placeholder = field.placeholder?.trim();
      }
      if (field.maxLength != null) item.max_length = Number(field.maxLength);
      if (field.min != null) item.min = Number(field.min);
      if (field.max != null) item.max = Number(field.max);
      if (field.type === "user" && field.multiple) item.multiple = true;
      if (field.type === "table") {
        item.columns = (field.columns ?? [])
          .filter(column => column.key.trim())
          .map(column => ({
            key: column.key.trim(),
            label: column.label.trim() || column.key.trim(),
            type: column.type || "text"
          }));
      }
      return item;
    });
}

export function buildNodesPayload(nodes: NodeRow[]) {
  return nodes.map((node, index) => ({
    name: node.name.trim(),
    order: index + 1,
    node_type: node.node_type,
    approve_type: node.approve_type,
    approve_ratio: Number(node.approve_ratio) || 100,
    assignee_type: node.assignee_type,
    assignee_value: node.assignee_value.trim(),
    condition: node.condition_field.trim()
      ? {
          field: node.condition_field.trim(),
          op: node.condition_op,
          value: parseConditionValue(node.condition_op, node.condition_value)
        }
      : {},
    // 节点级抄送：缺省空数组（旧行为是整字段丢失 → 编辑任意流程会清空既有抄送）
    cc_users: (node.cc_users ?? [])
      .map(item => String(item).trim())
      .filter(Boolean),
    // 出口路由：条件值按 op 规范化后提交；layout 为画布坐标
    routes: (node.routes || []).map(route => ({
      condition: route.condition?.field?.trim()
        ? {
            field: route.condition.field.trim(),
            op: route.condition.op || "eq",
            value: parseConditionValue(
              route.condition.op || "eq",
              String(route.condition.value ?? "")
            )
          }
        : (route.condition ?? {}),
      target: Number(route.target)
    })),
    layout:
      node.layout &&
      (node.layout.x !== undefined || node.layout.y !== undefined)
        ? node.layout
        : {},
    timeout_hours: Number(node.timeout_hours) || 0,
    timeout_action: TIMEOUT_ACTIONS.includes(node.timeout_action)
      ? node.timeout_action
      : "none"
  }));
}

/** 编辑态行模型 → 服务端载荷（表单字段 + 顺序化节点列表；baseUpdatedTime 为乐观锁基线） */
export function buildFlowPayload(
  basic: {
    name: string;
    code: string;
    is_active: boolean;
    initiator_roles?: string[];
  },
  fields: FieldRow[],
  nodes: NodeRow[],
  baseUpdatedTime?: string
) {
  return {
    name: basic.name.trim(),
    code: basic.code.trim(),
    is_active: basic.is_active,
    initiator_roles: (basic.initiator_roles ?? [])
      .map(item => String(item).trim())
      .filter(Boolean),
    ...(baseUpdatedTime ? { base_updated_time: baseUpdatedTime } : {}),
    form_schema: buildFormSchema(fields),
    nodes: buildNodesPayload(nodes)
  };
}
