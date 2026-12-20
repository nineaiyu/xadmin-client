import type { PreviewFieldRow } from "@/api/types/permission-preview";

/** 单模型字段白名单（readonly_fields 始终归一为数组） */
export interface FieldMatrixModel {
  model: string;
  model_label: string;
  fields: string[];
  field_labels: string[];
  readonly_fields: string[];
}

/** 字段标签渲染项：按 fields 原顺序附带只读标记 */
export interface FieldMatrixField {
  field: string;
  label: string;
  readonly: boolean;
}

/** 归一化后的字段权限条目（菜单 × 角色 × 模型 → 字段白名单） */
export interface FieldMatrixEntry {
  /** 唯一键（菜单主键，缺省回落菜单标题） */
  key: string;
  menu: string;
  role?: string;
  models: FieldMatrixModel[];
}

/** 输入模型：兼容未下发 readonly_fields 的载荷，归一后补齐空数组 */
type FieldMatrixModelInput = Omit<FieldMatrixModel, "readonly_fields"> & {
  readonly_fields?: string[];
};

/** 分组形态（角色/部门预览：一条含多个模型） */
interface GroupedFieldRow {
  menu: { pk: string; title: string };
  role?: { pk: string; name: string };
  models: FieldMatrixModelInput[];
}

type FieldRowInput = PreviewFieldRow | GroupedFieldRow;

function normalizeFieldModel(model: FieldMatrixModelInput): FieldMatrixModel {
  return {
    model: model.model,
    model_label: model.model_label,
    fields: model.fields,
    field_labels: model.field_labels,
    readonly_fields: model.readonly_fields ?? []
  };
}

/**
 * 字段标签展开：保持 fields 原顺序，仅标记位于只读集合内的字段
 * （服务端保证 readonly_fields ⊆ fields，这里再按集合交一次防止脏数据误标）。
 */
export function toFieldMatrixFields(
  model: Pick<FieldMatrixModel, "fields" | "field_labels" | "readonly_fields">
): FieldMatrixField[] {
  const readonly = new Set(model.readonly_fields);
  return model.fields.map((field, index) => ({
    field,
    label: model.field_labels[index] ?? field,
    readonly: readonly.has(field)
  }));
}

/**
 * 字段权限数据归一：扁平形态（用户预览一行一个模型）与分组形态
 * （角色/部门预览一行含 models[]）统一为 `FieldMatrixEntry[]`，
 * 供字段矩阵渲染件以同一份结构驱动表格与折叠两种形态。
 */
export function toFieldMatrixEntries(
  items: FieldRowInput[]
): FieldMatrixEntry[] {
  return items.map(item => {
    const models: FieldMatrixModel[] =
      "models" in item
        ? item.models.map(normalizeFieldModel)
        : [
            normalizeFieldModel({
              model: item.model,
              model_label: item.model_label,
              fields: item.fields,
              field_labels: item.field_labels,
              readonly_fields: item.readonly_fields
            })
          ];
    return {
      key: item.menu.pk || item.menu.title,
      menu: item.menu.title,
      role: item.role?.name,
      models
    };
  });
}
