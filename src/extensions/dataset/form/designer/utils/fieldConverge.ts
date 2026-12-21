import type {
  FormField,
  FormFieldType
} from "@/extensions/dataset/api/dataset/dform";

/**
 * 控件类型 → 属性收敛（单一事实源）：字段表行内改类型与属性弹窗确认共用。
 *
 * 清除与当前控件类型无关的属性，避免 schema 携带后端会拒绝的残留键——
 * 典型现场：行内把 select 改成 input 后残留 options，保存被后端拒绝
 * （「Field ... does not accept options」），用户滞留弹窗无法保存。
 * 清单与后端 dataset/utils/dform.py 的校验口径一一对应。
 */

const TEXT_TYPES: FormFieldType[] = ["input", "textarea"];
const NUMBER_TYPES: FormFieldType[] = ["number", "amount"];
const OPTIONED_TYPES: FormFieldType[] = ["select", "radio", "checkbox"];
/** 可携带 filterable 的控件类型（与服务端 FILTERABLE_TYPES 同口径） */
const FILTERABLE_TYPES: FormFieldType[] = [
  "input",
  "textarea",
  "number",
  "amount",
  "select",
  "radio",
  "checkbox",
  "date",
  "switch",
  "user",
  "cascader",
  "formula"
];

const hasFlatOptions = (field: FormField) =>
  (field.options ?? []).some(item => typeof item !== "string");
const hasTreeOptions = (field: FormField) =>
  (field.options ?? []).some(item => typeof item === "string");

/**
 * 必填记忆：公式字段只读、服务端拒绝 required，切到 formula 时先把原值暂存，
 * 切回普通控件再恢复（否则「改成公式再改回来」会静默丢掉必填配置）。
 * 用户显式改过必填（非 formula 状态下有值）时以用户值为准。
 * 按字段对象记忆：仅在同一行对象的类型切换链路内保持。
 */
const requiredMemo = new WeakMap<FormField, boolean>();

function convergeRequired(field: FormField, isFormula: boolean): void {
  if (isFormula) {
    if (typeof field.required === "boolean") {
      requiredMemo.set(field, field.required);
    }
    delete field.required;
    return;
  }
  if (field.required === undefined) {
    const remembered = requiredMemo.get(field);
    if (remembered !== undefined) field.required = remembered;
  }
}

/** 必填记忆随字段对象转移：属性弹窗确认会以新对象替换行对象，不转移就会丢记忆 */
export function carryRequiredMemo(from: FormField, to: FormField): void {
  const remembered = requiredMemo.get(from);
  if (remembered === undefined) return;
  requiredMemo.set(to, remembered);
}

/** 可必填判定：公式字段为计算列、只读，服务端拒绝 required（与 dform.py 同口径）。 */
export function canFieldBeRequired(field: Pick<FormField, "type">): boolean {
  return field.type !== "formula";
}

/**
 * 就地收敛字段属性（删除与 type 不匹配的键），返回同一字段对象。
 * 调用方语义：行内编辑直接改 row；属性弹窗在确认时对副本调用。
 */
export function convergeFieldAttributes(field: FormField): FormField {
  const { type } = field;
  const isText = TEXT_TYPES.includes(type);
  const isNumber = NUMBER_TYPES.includes(type);
  const isOptioned = OPTIONED_TYPES.includes(type);
  const isFormula = type === "formula";

  if (!isText) delete field.max_length;
  if (!isNumber) {
    delete field.min;
    delete field.max;
  }
  if (!["amount", "formula"].includes(type)) delete field.precision;
  if (type !== "user") delete field.multiple;
  if (type !== "table") delete field.columns;
  if (!isFormula) {
    delete field.formula;
  } else if (field.precision === undefined) {
    // 计算字段展示精度缺省 2（后端同口径）
    field.precision = 2;
  }
  convergeRequired(field, isFormula);
  if (!FILTERABLE_TYPES.includes(type) || !field.filterable)
    delete field.filterable;

  if (isOptioned) {
    const dict = (field.dict ?? "").trim();
    if (dict) {
      // 字典与内联选项互斥（后端同口径）：绑定字典时清空内联选项
      field.dict = dict;
      field.options = [];
    } else {
      delete field.dict;
      // 平铺选项控件只接受字符串数组：从级联切来时形态不符，清空待重填
      if (hasFlatOptions(field)) delete field.options;
    }
  } else {
    delete field.dict;
    if (type === "cascader") {
      // 级联选项是树形节点数组：从平铺控件切来时形态不符，清空待重填
      if (hasTreeOptions(field)) delete field.options;
    } else {
      delete field.options;
    }
  }
  return field;
}
