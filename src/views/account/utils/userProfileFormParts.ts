import { computed, type Ref } from "vue";
import type { useI18n } from "vue-i18n";
import type { PlusColumn, RecordType } from "plus-pro-components";
import { FORM_SPAN_FIELD, FORM_SPAN_FULL } from "@/utils/formSpan";
import { formatFormColumns, formatOptions } from "@/views/system/hooks";
import { handleOperation } from "@/components/RePlusPage";
import type { useApiAuth } from "./useApiAuth";

/**
 * 资料表单的列定义与更新动作（自 useUserProfileForm 抽出）：hook 只持有
 * 状态与加载/上传接线。
 */

type TFunction = ReturnType<typeof useI18n>["t"];
type TEFunction = ReturnType<typeof useI18n>["te"];
type AccountApi = ReturnType<typeof useApiAuth>["api"];

/** 资料表单实例（PlusForm 暴露的 formInstance.validate） */
export type ProfileFormRef = Ref<
  | {
      formInstance?: {
        validate: (callback: (valid: boolean) => void) => void;
      };
    }
  | undefined
>;

/**
 * 资料表单列：头像与操作行独占整行，其余字段按单行档并排——满宽输入框在超宽屏上
 * 既难读也难扫，档位常量与设置页表单同源（见 `@/utils/formSpan`）。
 */
export function buildProfileColumns(
  choicesDict: Ref<RecordType>,
  t: TFunction,
  te: TEFunction
): PlusColumn[] {
  const columns: PlusColumn[] = [
    {
      prop: "avatar",
      valueType: "input",
      colProps: FORM_SPAN_FULL
    },
    {
      prop: "username",
      valueType: "input",
      colProps: FORM_SPAN_FIELD
    },
    {
      prop: "nickname",
      valueType: "input",
      colProps: FORM_SPAN_FIELD
    },
    {
      prop: "gender",
      valueType: "select",
      colProps: FORM_SPAN_FIELD,
      options: computed(() => {
        return formatOptions(choicesDict.value["gender"]);
      })
    },
    {
      prop: "operation",
      valueType: "input",
      hasLabel: false,
      colProps: FORM_SPAN_FULL
    }
  ];
  // formatFormColumns 的 te 形参按宽松签名声明；vue-i18n 的 te 第二参数是字面量联合，
  // 严格函数参数检查下不兼容，这里按同一语义转发。
  const teForFormat = (key: string, locale?: string) =>
    te(key, locale as Parameters<TEFunction>[1]);
  formatFormColumns({}, columns, t, teForFormat, "userinfo");
  return columns;
}

/** 资料更新：先过表单校验，只提交可编辑字段，成功后回刷 */
export function createProfileUpdate({
  formRef,
  t,
  api,
  onUpdated
}: {
  formRef: ProfileFormRef;
  t: TFunction;
  api: AccountApi;
  onUpdated: () => void;
}) {
  return (row: RecordType) => {
    formRef.value?.formInstance?.validate((valid: boolean) => {
      if (valid) {
        handleOperation({
          t,
          apiReq: api.partialUpdate(
            {},
            {
              username: row.username,
              nickname: row.nickname,
              gender: row.gender
            }
          ),
          success() {
            onUpdated();
          }
        });
      }
    });
  };
}
