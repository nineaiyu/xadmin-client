import { h } from "vue";
import { ElText } from "element-plus";
import { formatBytes } from "@pureadmin/utils";
import {
  renderBooleanTag,
  type PageTableColumn
} from "@/components/RePlusPage";
import { renderTagsCell } from "@/utils/tagTone";
import type { useI18n } from "vue-i18n";
import type { usePublicHooks } from "@/views/system/hooks";

type TFunction = ReturnType<typeof useI18n>["t"];
type TagStyle = ReturnType<typeof usePublicHooks>["tagStyle"];

/** 布尔标记列（is_upload / is_tmp）：是/否标签，字段取列 prop */
export function formatFileBooleanColumn(
  column: PageTableColumn,
  { t, tagStyle }: { t: TFunction; tagStyle: TagStyle }
) {
  column["cellRenderer"] = renderBooleanTag({
    t,
    tagStyle,
    field: column.prop as string,
    actionMap: { true: t("labels.yes"), false: t("labels.no") }
  });
}

/** 文件大小列：主色文本展示格式化后的字节数 */
export function formatFileSizeColumn(column: PageTableColumn) {
  column["cellRenderer"] = ({ row }) =>
    h(ElText, { type: "primary" }, () => {
      return formatBytes(row[column._column?.key as string]);
    });
}

/** 通用标签列：数组字段需页面自渲染（框架对数组只做 String 化） */
export function formatFileTagsColumn(column: PageTableColumn) {
  column["cellRenderer"] = renderTagsCell;
}
