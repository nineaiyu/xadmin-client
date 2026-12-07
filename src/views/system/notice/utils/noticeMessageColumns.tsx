import { h, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { useConfirm } from "@/hooks/useConfirm";
import NoticeMessageEditor from "@/views/system/notice/components/NoticeMessageEditor.vue";
import { noticeMessageHasContent } from "./noticeFormRules";
import { resolveMessageFormat } from "@/utils/noticeFormat";
import type { NoticeColumnHandler } from "./types";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * 通知公告表单的正文两列（自 buildNoticeFormColumns 拆出）：正文格式（切换需二次
 * 确认）与正文编辑器（按格式渲染富文本 / Markdown）。等级 / 类型 / 接收对象列见
 * noticeColumns。
 */

/**
 * 正文格式：创建时可选，编辑态锁定；切换格式会改变正文解释方式，
 * 非空正文需二次确认后清空（避免同一份源码被两种渲染器误解）
 */
export function createMessageFormatColumn({
  t,
  confirm
}: {
  t: TFunction;
  confirm: ReturnType<typeof useConfirm>;
}): NoticeColumnHandler {
  return ({ column, formValue, isAdd }) => {
    const fieldProps = (column["fieldProps"] ?? {}) as Record<string, unknown>;
    column["fieldProps"] = fieldProps;
    if (!isAdd) {
      fieldProps.disabled = true;
      column["tooltip"] = t("systemNotice.formatLocked");
      return column;
    }

    let previous = resolveMessageFormat(formValue?.value?.message_format);
    let previousValue: unknown = formValue?.value?.message_format ?? {
      value: previous
    };
    fieldProps.onChange = async (value: unknown) => {
      const next = resolveMessageFormat(value);
      if (next === previous) return;
      if (noticeMessageHasContent(formValue?.value?.message)) {
        if (
          !(await confirm(t("systemNotice.formatSwitchConfirm"), {
            title: t("systemNotice.formatSwitchTitle"),
            type: "warning",
            confirmButtonText: t("buttons.confirm")
          }))
        ) {
          // 取消切换：恢复原选项，正文保持不变
          if (formValue?.value) {
            formValue.value.message_format = previousValue;
          }
          return;
        }
        if (formValue?.value) {
          formValue.value.message = "";
          formValue.value.files = [];
        }
      }
      previous = next;
      previousValue = formValue?.value?.message_format ?? { value: next };
    };
    return column;
  };
}

/** 消息正文：按正文格式渲染富文本 / Markdown 编辑器，附件清单回写表单值 files */
export const messageColumn: NoticeColumnHandler = ({ column, formValue }) => {
  column["hasLabel"] = false;
  // 正文编辑器占满整行（弹窗内容区自适应），不受半宽列/标签宽度挤压
  column["colProps"] = { xs: 24, sm: 24, md: 24, lg: 24, xl: 24 };
  column["renderField"] = (
    value: unknown,
    onChange: (val: unknown) => void
  ) => {
    const isMarkdown =
      resolveMessageFormat(formValue?.value?.message_format) === "markdown";
    return h(NoticeMessageEditor, {
      modelValue: value as string,
      format: formValue?.value?.message_format ?? "html",
      // Markdown 分栏编辑给弹窗留出更多垂直空间；富文本保持原高度
      minHeight: isMarkdown ? 320 : 400,
      onChange: ({
        messages,
        files
      }: {
        messages: Ref<string | undefined>;
        files: string[];
      }) => {
        onChange(messages);
        if (formValue?.value) formValue.value.files = files;
      }
    });
  };
  return column;
};
