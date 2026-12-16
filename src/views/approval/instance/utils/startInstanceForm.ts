import type { FormItemRule, FormRules } from "element-plus";
import type { useI18n } from "vue-i18n";

/**
 * 发起申请弹窗的表单元数据与载荷归一化（纯逻辑，不含组件状态）。
 *
 * 控件面与 FlowFormField 对齐（text/textarea/number/date/daterange/select/radio/
 * checkbox/switch/upload/table/user）；动态字段统一按字符串收集，提交前按控件类型
 * 归一（number 转数值，与后端条件运算口径一致）。
 */

export type TFunction = ReturnType<typeof useI18n>["t"];

/** available-flows 下发的 form_schema 控件 */
export type FormField = {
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
  columns?: Array<{ key: string; label: string; type: string }>;
};

/** 发起人自选审批人的节点（available-flows 下发） */
export type SelectNode = { order: number; name: string; pool?: string };

export type FlowOption = {
  pk: string;
  name: string;
  code: string;
  form_schema?: FormField[];
  select_nodes?: SelectNode[];
};

/** 空值形态为数组的控件 */
const ARRAY_TYPES = ["checkbox", "daterange", "upload", "table"];

const isArrayField = (field: FormField) =>
  ARRAY_TYPES.includes(field.type ?? "");

/** 提交为数组的控件：多选 user 与多值控件 */
const isMultiValueField = (field: FormField) =>
  (field.type === "user" && !!field.multiple) || isArrayField(field);

/** 各控件的空值形态（切换流程/初始化时统一重建） */
export function emptyValueFor(field: FormField): unknown {
  if (isArrayField(field)) return [];
  if (field.type === "switch") return false;
  if (field.type === "number") return undefined;
  if (field.type === "user") return field.multiple ? [] : "";
  return "";
}

/**
 * 按字段清单重建表单值：`source` 命中的值原样回填（重新提交场景），
 * 缺省取控件空值（切换流程时清空旧流程残留，避免误提交）。
 */
export function buildValues(
  fields: FormField[],
  source?: Record<string, unknown> | null
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = source?.[field.key];
    next[field.key] =
      raw === null || raw === undefined ? emptyValueFor(field) : raw;
  }
  return next;
}

/** 审批人节点槽位（发起人自选审批人）：{节点 order: 用户名数组} */
export function buildNodeAssignees(
  nodes: SelectNode[]
): Record<string, string[]> {
  const assignees: Record<string, string[]> = {};
  for (const node of nodes) assignees[String(node.order)] = [];
  return assignees;
}

/**
 * 收集发起人自选审批人：任一节点空选即返回该节点（调用方提示并中止提交），
 * 全部选齐则返回按节点归位的载荷。
 */
export function collectNodeAssignees(
  nodes: SelectNode[],
  picked: Record<string, string[]>
): { missing: SelectNode | null; nodeAssignees: Record<string, string[]> } {
  const nodeAssignees: Record<string, string[]> = {};
  for (const node of nodes) {
    const users = picked[String(node.order)] ?? [];
    if (!users.length) return { missing: node, nodeAssignees: {} };
    nodeAssignees[String(node.order)] = users;
  }
  return { missing: null, nodeAssignees };
}

/** 提交载荷：按控件类型归一动态表单值（number 空值为 null，其余控件按各自形态兜底） */
export function normalizeFormData(
  fields: FormField[],
  values: Record<string, unknown>
): Record<string, unknown> {
  const formData: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = values[field.key];
    switch (field.type) {
      case "number":
        formData[field.key] =
          raw === "" || raw === null || raw === undefined ? null : Number(raw);
        break;
      case "checkbox":
      case "daterange":
      case "upload":
      case "table":
        formData[field.key] = Array.isArray(raw) ? raw : [];
        break;
      case "switch":
        formData[field.key] = !!raw;
        break;
      case "user":
        formData[field.key] = field.multiple
          ? Array.isArray(raw)
            ? raw
            : []
          : (raw ?? "");
        break;
      default:
        formData[field.key] = raw ?? "";
    }
  }
  return formData;
}

/** 校验规则：流程/标题必填 + 动态字段必填与数字形态（prop 与 `values.<key>` 对应） */
export function buildRules(fields: FormField[], t: TFunction): FormRules {
  const base: FormRules = {
    flow: [
      {
        required: true,
        message: t("systemApprovalInstance.flowRequired"),
        trigger: "change"
      }
    ],
    title: [
      {
        required: true,
        message: t("systemApprovalInstance.titleRequired"),
        trigger: "blur"
      }
    ]
  };
  for (const field of fields) {
    const fieldRules: FormRules[string] = [];
    if (field.required && field.type !== "switch") {
      const rule: FormItemRule = {
        required: true,
        message: t("systemApprovalInstance.fieldRequired", {
          label: field.label ?? field.key
        }),
        trigger: "blur"
      };
      if (isMultiValueField(field)) rule.type = "array";
      fieldRules.push(rule);
    }
    // number 字段前置拦截非数值输入：Number("abc") 为 NaN，提交后端必 400
    if (field.type === "number") {
      fieldRules.push({
        validator: (
          _rule: unknown,
          value: unknown,
          callback: (_error?: Error) => void
        ) => {
          const raw = String(value ?? "").trim();
          if (raw !== "" && Number.isNaN(Number(raw))) {
            callback(
              new Error(
                t("systemApprovalInstance.numberInvalid", {
                  label: field.label ?? field.key
                })
              )
            );
            return;
          }
          callback();
        },
        trigger: "blur"
      });
    }
    if (fieldRules.length) {
      base[`values.${field.key}`] = fieldRules;
    }
  }
  return base;
}
