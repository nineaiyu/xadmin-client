import { h } from "vue";
import { ElTag } from "element-plus";
import { statusTagProps } from "@/utils/dict";
import { SUBMISSION_STATUS_TAG_TYPE } from "@/extensions/dataset/form/utils/submissionStatus";
import type { PageTableColumn } from "@/components/RePlusPage";
import type { RecordType } from "plus-pro-components";
import type { SubmissionItem } from "@/extensions/dataset/api/dataset/dform";
import { submissionDataText } from "./submissionData";
import { useFormMyRowButtons } from "./formMyRowButtons";
import type { useI18n } from "vue-i18n";
type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 我的填报列渲染：状态列语义色 tag、提交数据摘要列、搜索区裁剪与行操作按钮
 * （按钮声明见 formMyRowButtons.ts；行为动作由 useFormMyActions 注入装配）。
 */
export function useFormMyColumns({
  t,
  locale,
  canEdit,
  canDestroy,
  canResubmit,
  canSubmit,
  canCancel,
  actions
}: {
  t: TFunction;
  /** 界面语言：多值摘要的分隔符随之切换 */
  locale?: { readonly value: string };
  canEdit: boolean;
  canDestroy: boolean;
  canResubmit: boolean;
  canSubmit: boolean;
  canCancel: boolean;
  actions: {
    openDetail: (row: SubmissionItem) => void;
    openEdit: (row: SubmissionItem) => void;
    submitDraft: (row: SubmissionItem) => void;
    resubmit: (row: SubmissionItem) => void;
    remove: (row: SubmissionItem) => void;
    cancel: (row: SubmissionItem) => void;
  };
}) {
  /** 状态列：字典色优先、缺省按状态语义兜底；无状态（无需审批）不留空 */
  const renderStatus = (row: SubmissionItem) => {
    const status = row.status;
    if (!status?.value) {
      return h(
        "span",
        { class: "text-xs text-(--el-text-color-secondary)" },
        t("dform.noApprovalNeeded")
      );
    }
    return h(
      ElTag,
      {
        size: "small",
        "data-testid": "submission-status-tag",
        ...statusTagProps(status, SUBMISSION_STATUS_TAG_TYPE)
      },
      () => status.label
    );
  };

  const listColumnsFormat = (columns: PageTableColumn[]) => {
    const formatted: PageTableColumn[] = [];
    columns.forEach(column => {
      const key = column._column?.key as string;
      // 个人页不展示提交人列（全部为本人），减少噪声
      if (key === "creator") return;
      if (key === "status") {
        column["width"] = 120;
        column["cellRenderer"] = ({ row }) =>
          renderStatus(row as SubmissionItem);
      }
      if (key === "created_time") column["width"] = 170;
      formatted.push(column);
      if (key === "form_name") {
        // 提交数据摘要列：后端 table_fields 不含 data，由页面注入
        formatted.push({
          _column: { key: "data" },
          label: t("dform.submissionData"),
          minWidth: 240,
          cellRenderer: ({ row }: { row: RecordType }) => {
            const data = (row as SubmissionItem).data ?? {};
            const textOptions = {
              tableRows: (count: number) => t("formData.tableRows", { count }),
              locale: locale?.value
            };
            return h(
              "span",
              {
                class: "block truncate text-xs",
                title: submissionDataText(data, {
                  ...textOptions,
                  maxLength: 0
                })
              },
              submissionDataText(data, textOptions)
            );
          }
        } as PageTableColumn);
      }
    });
    return formatted;
  };

  /** 搜索区：提交人筛选对个人页无意义，移除 */
  const searchColumnsFormat = (columns: PageTableColumn[]) =>
    columns.filter(column => column._column?.key !== "creator");

  const { operationButtonsProps } = useFormMyRowButtons({
    t,
    flags: { canEdit, canDestroy, canResubmit, canSubmit, canCancel },
    actions
  });

  return { listColumnsFormat, searchColumnsFormat, operationButtonsProps };
}
