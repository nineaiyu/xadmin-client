import { computed, unref, type Ref, type VNode } from "vue";
import type { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { useConfirm } from "@/hooks/useConfirm";
import { NoticeChoices } from "@/constants/notice";
import { NOTICE_TARGET_AUTH, noticeTypeOptionLocked } from "./noticeFormRules";
import {
  createMessageFormatColumn,
  messageColumn
} from "./noticeMessageColumns";
import type { NoticeColumnCtx, NoticeColumnHandler } from "./types";

type TFunction = ReturnType<typeof useI18n>["t"];

/** plus-pro select 选项条目（value 为对象形态，供 fieldSlot 展示与禁用判定） */
type ElTextType = "" | "primary" | "success" | "warning" | "info" | "danger";
type SelectOption = {
  label?: string;
  value?: { value?: string | number; color?: string | null };
  fieldItemProps?: { disabled?: boolean };
  fieldSlot?: () => VNode;
};

/** 列 options 在框架侧恒为 ComputedRef：列处理器必须解包后再遍历 */
function optionList(column: NoticeColumnCtx["column"]): SelectOption[] {
  const options = unref(
    column?.options as SelectOption[] | Ref<SelectOption[]>
  );
  return Array.isArray(options) ? options : [];
}

/** 接收对象列显隐：通知类型匹配且具备对应搜索权限 */
function noticeTargetColumn(target: number): NoticeColumnHandler {
  return ({ column, formValue }) => {
    column["hideInForm"] = computed(() => {
      return !(
        formValue?.value?.notice_type?.value === target &&
        hasAuth(NOTICE_TARGET_AUTH[target])
      );
    });
    return column;
  };
}

/** 等级：字典驱动（notice_level）——选项色字典 color 优先（style），
 * 无色回退「value 即 el-text 类型色」契约 */
const level: NoticeColumnHandler = ({ column }) => {
  optionList(column).forEach(option => {
    option["fieldSlot"] = () => (
      <el-text
        type={option.value?.value as ElTextType}
        style={option.value?.color ? { color: option.value.color } : undefined}
      >
        {option.label}
      </el-text>
    );
  });
  return column;
};

const files: NoticeColumnHandler = ({ column }) => {
  column.hideInForm = true;
  return column;
};

/** 类型：编辑态锁定；公告类型选项按 `announcement:SystemNotice` 权限放开 */
const noticeType: NoticeColumnHandler = ({ column, isAdd }) => {
  const fieldProps = (column["fieldProps"] ?? {}) as { disabled?: boolean };
  column["fieldProps"] = fieldProps;
  if (!isAdd) {
    fieldProps.disabled = true;
  }
  optionList(column).forEach(option => {
    const fieldItemProps = (option.fieldItemProps ??= {}) as {
      disabled?: boolean;
    };
    if (
      noticeTypeOptionLocked(
        option.value?.value,
        hasAuth("announcement:SystemNotice"),
        hasAuth("create:SystemNotice")
      )
    ) {
      fieldItemProps.disabled = true;
    }
  });
  return column;
};

/**
 * 通知公告表单列装配：等级选项着色、类型联动接收对象列显隐（映射见 NOTICE_TARGET_AUTH）。
 * 正文格式与正文编辑器两列见 noticeMessageColumns。
 */
export function buildNoticeFormColumns({ t }: { t: TFunction }) {
  return {
    level,
    files,
    notice_type: noticeType,
    message_format: createMessageFormatColumn({ t, confirm: useConfirm() }),
    notice_user: noticeTargetColumn(NoticeChoices.USER),
    notice_dept: noticeTargetColumn(NoticeChoices.DEPT),
    notice_role: noticeTargetColumn(NoticeChoices.ROLE),
    notice_post: noticeTargetColumn(NoticeChoices.POST),
    message: messageColumn
  };
}
