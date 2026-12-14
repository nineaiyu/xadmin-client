import { cloneDeep } from "lodash-es";
import { nextTick, type Ref } from "vue";
import { message } from "@/utils/message";
import { scrollToFirstError } from "@/hooks/useFormScrollToError";
import { stripHiddenFormFields } from "./hiddenFormFields";
import type { RecordType } from "plus-pro-components";
import type { DialogOptions } from "@/components/ReDialog/index";
import type { DrawerOptions } from "@/components/ReDrawer/index";
import type {
  DialogFormInstance,
  RawColumn,
  formDialogDrawerOptions
} from "./handle-dialog";

type DialogOpenOptions = Partial<DrawerOptions & DialogOptions>;
type DialogBeforeSure = NonNullable<DialogOpenOptions["beforeSure"]>;

/**
 * 保存前校验与提交（自 handle-dialog.ts 抽出）：多实例（分页签）统一校验 →
 * beforeSubmit 改写 → 剔除联动隐藏列 → 交给页面保存回调；校验失败定位首个错误字段。
 */
export function createBeforeSure({
  formOptions,
  formRef,
  editColumns
}: {
  formOptions: formDialogDrawerOptions;
  formRef: Ref<DialogFormInstance | undefined>;
  editColumns: Record<string, RawColumn>;
}): DialogBeforeSure {
  return async (done, { options, closeLoading }) => {
    const FormRef = formRef.value?.getRef();
    if (!FormRef) {
      // 内容组件尚未就绪（极端时序）：收口 loading 直接返回，避免保存按钮卡死
      closeLoading();
      return;
    }
    const allFormInstances = FormRef?._allInstances ?? [FormRef]; // 获取所有 PlusForm 实例
    const formInlineData = cloneDeep(options.props?.formInline ?? {});

    const success = (detail?: string, close: boolean = true) => {
      message(detail ?? formOptions?.t("results.success"), {
        type: "success"
      });
      closeLoading();
      if (close) {
        done();
      }
    };

    const failed = (detail: string, close = false) => {
      message(
        formOptions?.t("results.failedWithDetail", { detail }) ?? detail,
        {
          type: "error"
        }
      );
      closeLoading();
      if (close) {
        done();
      }
    };

    for (let i = 0; i < allFormInstances.length; i++) {
      const instance = allFormInstances[i];
      const valid = await instance?.validate(valid => {
        if (!valid) {
          formRef.value?.setActiveName?.(i);
          closeLoading();
        }
      });
      if (!valid) {
        // 错误定位：先等页签切换渲染（上方回调）再滚动到首个错误字段并聚焦；
        // EP 内置 scrollToError 发生在切页签之前，对未激活页签的滚动不可见
        await nextTick();
        scrollToFirstError(instance);
        return;
      }
    }
    const submitted = formOptions?.beforeSubmit
      ? await formOptions.beforeSubmit({
          formData: formInlineData,
          formRef: formRef,
          formOptions
        })
      : undefined;
    // 隐藏列（含联动 computed）在提交前剔除：后端 PATCH 语义是「未提交键保留」，
    // 否则用户把字段隐藏后旧值仍会被写回，表现为「字段消失但值没清」
    const formData = stripHiddenFormFields(
      (submitted as RecordType | undefined) || formInlineData,
      // 必须传解析后的列对象：formOptions.columns 是「列解析器函数表」，
      // 函数表没有 hideInForm，联动隐藏列会被整批放过（创建态提交旧值）
      Object.values(editColumns)
    );
    formOptions?.saveCallback?.({
      formData,
      formRef: FormRef,
      closeLoading,
      formOptions,
      success,
      failed,
      done,
      // 服务端校验错误定位：分页签表单需切到错误所在页签
      setActiveName: (index: number) => formRef.value?.setActiveName?.(index)
    });
  };
}
