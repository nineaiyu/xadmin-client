import { ref } from "vue";
import {
  formatPageColumns,
  type PageTableColumn
} from "@/components/RePlusPage";
import { formatFileAccessUrlColumn } from "./fileAccessUrlColumn";
import { formatFilePreviewKindColumn } from "./filePreviewKindColumn";
import {
  formatFileBooleanColumn,
  formatFileSizeColumn,
  formatFileTagsColumn
} from "./fileValueColumns";
import type { useI18n } from "vue-i18n";
import type { usePublicHooks } from "@/views/system/hooks";
import type { RecordType } from "plus-pro-components";

type TFunction = ReturnType<typeof useI18n>["t"];
type TagStyle = ReturnType<typeof usePublicHooks>["tagStyle"];

/**
 * 文件列表列渲染（自 hook.tsx 抽出）：访问链接、上传/临时标记、行内预览入口、
 * 文件大小与标签列。
 *
 * `access_url` 对上传文件不再渲染 `/media/` 直链（该路径只校验登录态，
 * 不校验文件行级数据权限、也不记 FileAccessLog），改为复用受鉴权下载动作；
 * 只有外链登记行（`is_upload=false`）保留直接打开——地址本身就在外部。
 * 各列处理器见 fileAccessUrlColumn / filePreviewKindColumn / fileValueColumns。
 */
export function buildFileColumns({
  t,
  tagStyle,
  canPreview,
  canDownload,
  onDownload
}: {
  t: TFunction;
  tagStyle: TagStyle;
  canPreview?: boolean;
  canDownload?: boolean;
  onDownload?: (row: RecordType) => void | Promise<void>;
}) {
  /** 下载中的行键：避免重复点击，并给按钮 loading 反馈 */
  const downloadingKey = ref("");

  const listColumnsFormat = (columns: PageTableColumn[]) =>
    formatPageColumns(columns, {
      access_url: column =>
        formatFileAccessUrlColumn(column, {
          t,
          canDownload,
          downloadingKey,
          onDownload
        }),
      is_upload: column => formatFileBooleanColumn(column, { t, tagStyle }),
      is_tmp: column => formatFileBooleanColumn(column, { t, tagStyle }),
      preview_kind: column =>
        formatFilePreviewKindColumn(column, { t, canPreview }),
      filesize: formatFileSizeColumn,
      tags: formatFileTagsColumn
    });

  return { listColumnsFormat };
}
