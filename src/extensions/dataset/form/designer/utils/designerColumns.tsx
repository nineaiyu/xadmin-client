import { h } from "vue";
import { ElTag } from "element-plus";
import {
  formatPageColumns,
  type PageColumn,
  type PageTableColumn
} from "@/components/RePlusPage";
import type { DynamicFormItem } from "@/extensions/dataset/api/dataset/dform";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 表单设计列表列宽（px）：「更新时间列被固定操作列遮半截」的修复配套。
 * 列宽合计（含多选列 48 与操作列实测内容宽约 276）在 1440 视口
 * （内容区约 1122px）下收敛到容器之内；名称 / 审批流程保宽度，
 * 激活状态与描述等辅助列收窄，时间列按 19 字符串取一行完整宽度。
 */
const DESIGNER_COLUMN_WIDTHS: Record<
  string,
  { minWidth?: number; width?: number }
> = {
  name: { minWidth: 140 },
  schema: { minWidth: 100 },
  approval_flow: { minWidth: 110 },
  // 布尔列渲染器写固定 width=120（renderers-form 的 radio 档），覆盖 width 才生效
  is_active: { width: 90 },
  approval_required: { width: 100 },
  description: { minWidth: 84 },
  updated_time: { width: 170 }
};

/**
 * 表单设计列表列渲染（自 hook.tsx 抽出）：schema 列渲染「字段数」；
 * is_active / approval_required 渲染为语义 tag（覆盖框架对 boolean 列的
 * 自动开关渲染，与迁移前标签口径一致）；详情抽屉不渲染 schema 列。
 */
export function useDesignerColumns({ t }: { t: TFunction }) {
  /** 列渲染器（与宽度档位可能同键：装配时先写宽度再挂渲染器，两者都生效） */
  const renderers: Record<string, (column: PageTableColumn) => void> = {
    schema: column => {
      column["cellRenderer"] = ({ row }) =>
        h("span", String((row as DynamicFormItem).schema_fields_count ?? 0));
    },
    is_active: column => {
      column["cellRenderer"] = ({ row }) => {
        const active = (row as DynamicFormItem).is_active;
        return h(
          ElTag,
          { size: "small", type: active ? "success" : "info" },
          () => (active ? t("dform.active") : t("dform.inactive"))
        );
      };
    },
    approval_required: column => {
      column["cellRenderer"] = ({ row }) => {
        const required = (row as DynamicFormItem).approval_required;
        return h(
          ElTag,
          { size: "small", type: required ? "warning" : "info" },
          () => (required ? t("dform.approvalOn") : t("dform.approvalOff"))
        );
      };
    }
  };

  const listColumnsFormat = (columns: PageTableColumn[]) =>
    formatPageColumns(
      columns,
      Object.fromEntries(
        [
          ...new Set([
            ...Object.keys(DESIGNER_COLUMN_WIDTHS),
            ...Object.keys(renderers)
          ])
        ].map(key => [
          key,
          (column: PageTableColumn) => {
            const size = DESIGNER_COLUMN_WIDTHS[key];
            if (size?.minWidth !== undefined)
              column["minWidth"] = size.minWidth;
            if (size?.width !== undefined) column["width"] = size.width;
            renderers[key]?.(column);
          }
        ])
      )
    );

  /** 详情抽屉不渲染 schema 列：列表行不含 schema 全文（只带字段数），避免空行 */
  const detailColumnsFormat = (columns: PageColumn[]) =>
    columns.filter(column => column._column?.key !== "schema");

  return { listColumnsFormat, detailColumnsFormat };
}
