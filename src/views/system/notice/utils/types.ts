/** 通知公告表单共享类型 */
import type { Ref } from "vue";
import type { RecordType } from "plus-pro-components";

/**
 * 列处理器上下文（框架按列回调）：column 为当前列定义（options 在框架侧恒为
 * ComputedRef），formValue 为弹窗表单值，isAdd 标记新增态
 */
export type NoticeColumnCtx = {
  column: Record<string, unknown> & { options?: unknown };
  formValue?: Ref<RecordType>;
  isAdd?: boolean;
};

/** 列处理器：就地改写列定义并回传同一个对象 */
export type NoticeColumnHandler = (
  ctx: NoticeColumnCtx
) => Record<string, unknown>;
