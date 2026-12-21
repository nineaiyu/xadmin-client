import { h, shallowRef, type Ref } from "vue";
import type { RePlusPageProps } from "@/components/RePlusPage";
import type { WebhookEvent } from "@/extensions/open_platform/api/task/webhook";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import SubscriptionEventsField from "../components/SubscriptionEventsField.vue";

type TFunction = ReturnType<typeof useI18n>["t"];

/**
 * Webhook 订阅新增/编辑表单的元数据微调：
 * - `events`（JSONField）改为事件目录多选（候选来自 `events` 自定义 action），
 *   目录拉取失败时字段内给重试入口（候选为空 + 必填规则会把新建订阅卡死）；
 * - `secret`（write_only）改为密码框，编辑态留空 = 沿用原密钥，故必填规则仅在新建生效；
 * - `url` 给出协议示例占位（服务端只接受 http(s)）。
 */
export function useSubscriptionFormOptions({
  t,
  events,
  eventsFailed,
  reloadEvents
}: {
  t: TFunction;
  events: Ref<WebhookEvent[]>;
  /** 目录加载失败（字段内常驻重试入口） */
  eventsFailed: Ref<boolean>;
  reloadEvents: () => void | Promise<void>;
}) {
  const addOrEditOptions = shallowRef<RePlusPageProps["addOrEditOptions"]>({
    props: {
      columns: {
        url: ({ column }) => {
          column.fieldProps = {
            ...column.fieldProps,
            placeholder: "https://hooks.example.com/x"
          };
          return column;
        },
        secret: ({ column, isAdd }) => {
          column.fieldProps = {
            ...column.fieldProps,
            type: "password",
            showPassword: true,
            placeholder: isAdd
              ? t("webhook.secretHint")
              : t("webhook.secretKeep")
          };
          return column;
        },
        events: ({ column }) => {
          // JSON 编辑器让位给事件目录多选：renderField 优先级高于 valueType，需先清空
          delete column.renderField;
          column.renderField = (
            value: unknown,
            onChange: (value: unknown) => void
          ) =>
            h(SubscriptionEventsField, {
              modelValue: (value as string[] | undefined) ?? [],
              "onUpdate:modelValue": onChange,
              events,
              failed: eventsFailed,
              onRetry: () => void reloadEvents()
            });
          return column;
        }
      },
      formProps: {
        rules: ({
          isAdd,
          rawFormProps
        }: {
          isAdd?: boolean;
          rawFormProps?: { rules?: RecordType };
        }) => {
          const rules = rawFormProps?.rules ?? {};
          rules.secret = [
            {
              required: Boolean(isAdd),
              message: t("webhook.secretRequired"),
              trigger: "blur"
            }
          ];
          rules.events = [
            {
              type: "array",
              required: true,
              message: t("webhook.required"),
              trigger: "change"
            }
          ];
          return rules;
        }
      }
    }
  });

  return { addOrEditOptions };
}
