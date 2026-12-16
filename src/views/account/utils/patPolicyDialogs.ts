import { h, reactive } from "vue";
import { ElInput } from "element-plus";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import { addDialog } from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { message } from "@/utils/message";
import { invalidateMetaCache } from "@/utils/metaCache";
import { useDialogForm } from "@/hooks/useDialogForm";
import { personalAccessTokenApi } from "@/api/user/token";
import PatCallLogs from "../components/PatCallLogs.vue";

/**
 * 令牌访问策略弹层（自 AccessToken.vue 抽出）：IP 白名单编辑与调用记录查看。
 *
 * IP 白名单用多行文本承载（一行一条，空 = 不限），格式校验由服务端收口
 * （单个 IP 或 CIDR 网段）；调用记录内容组件自发起请求。
 */

type TFunction = ReturnType<typeof useI18n>["t"];

/** IP 白名单编辑：一行一条，空行与首尾空白丢弃 */
export function openPatIpAllowlistDialog({
  t,
  row,
  refresh
}: {
  t: TFunction;
  row: RecordType;
  refresh: () => void;
}) {
  const allowlist: string[] = Array.isArray(row.ip_allowlist)
    ? row.ip_allowlist.map(String)
    : [];
  const editor = reactive({ text: allowlist.join("\n") });
  const { beforeSure } = useDialogForm<string[]>({
    readPayload: () =>
      editor.text
        .split("\n")
        .map(item => item.trim())
        .filter(Boolean),
    submit: items =>
      personalAccessTokenApi.partialUpdate(row.pk, { ip_allowlist: items }),
    onSuccess: res => {
      invalidateMetaCache();
      message(String(res.detail ?? t("results.success")), { type: "success" });
      refresh();
    },
    onFail: res =>
      message(t("results.failedWithDetail", { detail: res.detail }), {
        type: "error"
      })
  });
  addDialog({
    title: t("accessToken.ipAllowlist"),
    width: dialogSize("sm"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () =>
      h("div", null, [
        h(ElInput, {
          type: "textarea",
          rows: 6,
          modelValue: editor.text,
          "onUpdate:modelValue": (value: string) => (editor.text = value),
          placeholder: t("accessToken.ipAllowlistPlaceholder")
        }),
        h(
          "div",
          { class: "el-form-item__help w-full! mt-1" },
          t("accessToken.ipAllowlistTip")
        )
      ]),
    beforeSure
  });
}

/** 调用记录弹窗：内容组件自发起请求（精确口径说明见弹窗内提示） */
export function openPatCallLogsDialog({
  t,
  row
}: {
  t: TFunction;
  row: RecordType;
}) {
  addDialog({
    title: `${t("accessToken.callLogs")} - ${row.name}`,
    width: dialogSize("lg"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    contentRenderer: () => h(PatCallLogs, { pk: row.pk })
  });
}
