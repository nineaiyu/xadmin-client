/**
 * 流程定义配置的类型与枚举常量（节点 / 表单字段 / 条件运算符），
 * 由 flowConfig.ts 门面再导出，外部引用路径不变。
 */

/** 出口路由（排他网关）：condition 命中即跳转 target 节点 order */
export type RouteItem = {
  condition?: { field?: string; op?: string; value?: unknown } | null;
  target: number;
};
export type ApiNode = {
  name: string;
  order: number;
  /** 节点类型：approval（审批）/ fork（并行分支）/ join（汇聚） */
  node_type?: string;
  approve_type?: string;
  approve_ratio?: number;
  assignee_type?: string;
  assignee_value?: string;
  condition?: { field?: string; op?: string; value?: unknown } | null;
  routes?: RouteItem[];
  layout?: { x?: number; y?: number };
  timeout_hours?: number;
  timeout_action?: string;
  /** 节点级默认抄送人（用户名数组）；实例发起时由后端解析为实例级快照 */
  cc_users?: string[];
};

export type TableColumn = {
  key: string;
  label: string;
  type: string;
};
export type FlowRow = {
  pk: string;
  name: string;
  code: string;
  is_active: boolean;
  /** 可发起角色 code 列表：空 = 所有用户可发起 */
  initiator_roles?: string[];
  /** 行版本戳：编辑抽屉保存时原样回传作乐观锁基线（后端比对拦截并发覆盖） */
  updated_time?: string;
  form_schema?: Array<{
    key: string;
    label?: string;
    type?: string;
    required?: boolean;
    options?: string[];
    dict?: string;
    placeholder?: string;
    max_length?: number;
    min?: number;
    max?: number;
    multiple?: boolean;
    columns?: TableColumn[];
  }>;
  /** 表单字段编辑锁：流程被 dform 绑定后 form_schema 由绑定表单单向投影维护 */
  form_schema_locked?: boolean;
  nodes?: ApiNode[];
};
export type NodeRow = {
  name: string;
  node_type: string;
  approve_type: string;
  approve_ratio: number;
  assignee_type: string;
  assignee_value: string;
  condition_field: string;
  condition_op: string;
  condition_value: string;
  routes: RouteItem[];
  layout: { x?: number; y?: number };
  timeout_hours: number;
  /** 超时自动动作（none/approve/reject/transfer_up；仅在 timeout_hours>0 时生效） */
  timeout_action: string;
  /** 节点级默认抄送人：编辑回显 + 保存回传（缺省会清空既有配置） */
  cc_users: string[];
};
export type FieldRow = {
  label: string;
  key: string;
  type: string;
  required: boolean;
  options: string;
  /** 字典 code（选项类控件，与 options 互斥） */
  dict?: string;
  placeholder?: string;
  maxLength?: number | null;
  min?: number | null;
  max?: number | null;
  /** 选人控件是否多选 */
  multiple?: boolean;
  /** 明细子表列定义（table 控件） */
  columns?: TableColumn[];
};

export const NODE_TYPES = ["approval", "fork", "join"];
export const APPROVE_TYPES = ["OR", "AND", "RATIO", "SEQ"];
export const ASSIGNEE_TYPES = [
  "role",
  "user",
  "leader",
  "field",
  "post",
  "select"
];
export const CONDITION_OPS = [
  "eq",
  "ne",
  "in",
  "not_in",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "is_empty",
  "not_empty"
];
/** 条件运算符可读文案（与审批类型/超时动作同走 i18n，避免表单中英混排） */
const CONDITION_OP_KEYS: Record<string, string> = {
  eq: "conditionOpEq",
  ne: "conditionOpNe",
  in: "conditionOpIn",
  not_in: "conditionOpNotIn",
  gt: "conditionOpGt",
  gte: "conditionOpGte",
  lt: "conditionOpLt",
  lte: "conditionOpLte",
  contains: "conditionOpContains",
  is_empty: "conditionOpIsEmpty",
  not_empty: "conditionOpNotEmpty"
};
export function conditionOpLabel(
  op: string,
  t: (key: string) => string
): string {
  const key = CONDITION_OP_KEYS[op];
  return key ? t(`systemApprovalFlow.${key}`) : op;
}
export const FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "date",
  "daterange",
  "select",
  "radio",
  "checkbox",
  "switch",
  "upload",
  "table",
  "user"
];
/** 超时自动动作（与后端 ApprovalFlowNode.TimeoutAction 同枚举） */
export const TIMEOUT_ACTIONS = ["none", "approve", "reject", "transfer_up"];
