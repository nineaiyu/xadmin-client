import { h, type Ref } from "vue";
import { ElButton, ElIcon, ElLink } from "element-plus";
import { Link } from "@element-plus/icons-vue";
import { isReadonlyCell, type PageTableColumn } from "@/components/RePlusPage";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 文件列表 `access_url` 列：访问链接 / 受鉴权下载入口。
 *
 * `access_url` 对上传文件不再渲染 `/media/` 直链（该路径只校验登录态，
 * 不校验文件行级数据权限、也不记 FileAccessLog），改为复用受鉴权下载动作；
 * 只有外链登记行（`is_upload=false`）保留直接打开——地址本身就在外部。
 */
export function formatFileAccessUrlColumn(
  column: PageTableColumn,
  {
    t,
    canDownload,
    downloadingKey,
    onDownload
  }: {
    t: TFunction;
    canDownload?: boolean;
    downloadingKey: Ref<string>;
    onDownload?: (row: RecordType) => void | Promise<void>;
  }
) {
  column["cellRenderer"] = scope => {
    const { row } = scope;
    const url = row?.[column._column?.key as string];
    // 回收站只读：不提供下载入口，降级为纯文本地址
    if (isReadonlyCell(scope)) {
      return h("span", url ?? "");
    }
    // 外链登记行：地址本身即外部 URL，保持直接打开
    if (!row?.is_upload) {
      if (!url) return h("span", "-");
      return h(
        ElLink,
        {
          type: "success",
          href: url,
          target: "_blank",
          rel: "noopener noreferrer"
        },
        {
          icon: () => h(ElIcon, null, () => h(Link)),
          default: () => t("systemUploadFile.fileLink")
        }
      );
    }
    // 上传文件：/media/ 直链只校验登录态，不记访问审计；
    // 统一复用受鉴权下载动作（数据权限 + FileAccessLog）
    if (!canDownload) return h("span", "-");
    return h(
      ElButton,
      {
        link: true,
        type: "success",
        loading: downloadingKey.value === String(row?.pk ?? ""),
        onClick: async () => {
          const key = String(row?.pk ?? "");
          if (downloadingKey.value === key) return;
          downloadingKey.value = key;
          try {
            await onDownload?.(row as RecordType);
          } finally {
            downloadingKey.value = "";
          }
        }
      },
      () => t("fileAccess.download")
    );
  };
}
