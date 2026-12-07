import { h } from "vue";
import { ElButton } from "element-plus";
import { isReadonlyCell, type PageTableColumn } from "@/components/RePlusPage";
import { openPreviewDrawer } from "../components/previewDrawer";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 文件列表 `preview_kind` 列：行内预览入口。
 *
 * 走 cellRenderer：操作列 slot 传入的 row 是空对象（框架现状），
 * 行级显隐只能在列渲染里取到真实行数据。
 */
export function formatFilePreviewKindColumn(
  column: PageTableColumn,
  { t, canPreview }: { t: TFunction; canPreview?: boolean }
) {
  column["cellRenderer"] = scope => {
    const { row } = scope;
    // 回收站只读：不提供预览入口
    if (isReadonlyCell(scope)) return h("span", "-");
    if (!row?.preview_kind || !canPreview) return h("span", "-");
    return h(
      ElButton,
      {
        link: true,
        type: "primary",
        onClick: () =>
          openPreviewDrawer({
            pk: row.pk,
            filename: row.filename,
            mime_type: row.mime_type,
            preview_kind: row.preview_kind
          })
      },
      () => t("systemUploadFile.preview")
    );
  };
}
