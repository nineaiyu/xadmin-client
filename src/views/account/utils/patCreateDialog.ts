import { h, ref } from "vue";
import { ElAlert, ElButton } from "element-plus";
import type { useI18n } from "vue-i18n";
import {
  addDialog,
  closeDialog,
  type DialogOptions
} from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { copyText } from "@/utils/clipboard";
import { useDialogForm } from "@/hooks/useDialogForm";
import { personalAccessTokenApi } from "@/api/user/token";
import AccessTokenCreateForm from "../components/AccessTokenCreateForm.vue";

/**
 * 创建令牌弹层 + 明文一次性展示弹层（自 AccessToken.vue 抽出）。
 *
 * 创建入口走专用弹层而不是框架内建的通用表单弹窗：创建成功后必须立刻把明文
 * 展示给用户（关闭后不可再读）。先关创建弹窗再开明文弹层（避免双弹窗叠层），
 * 最后刷新列表（useDialogForm 内 done 先于回调）。
 */

type TFunction = ReturnType<typeof useI18n>["t"];

export function openPatCreateDialog({
  t,
  refresh
}: {
  t: TFunction;
  refresh: () => void;
}) {
  /** 创建表单实例（每次打开重建，避免残留上一次的输入） */
  const createFormRef = ref<InstanceType<typeof AccessTokenCreateForm>>();

  /** 明文令牌复制（弹层内按钮使用；token 由调用参数带入，不依赖组件级 ref） */
  const copyTokenText = (token: string) => copyText(token);

  /** 明文一次性展示弹层（关闭后不可再读；统一走 ReDialog） */
  const openPlainToken = (token: string) => {
    const options: DialogOptions = {
      title: t("accessToken.createdTitle"),
      width: dialogSize("md"),
      draggable: true,
      closeOnClickModal: false,
      hideFooter: true,
      contentRenderer: () =>
        h("div", [
          h(ElAlert, {
            type: "warning",
            closable: false,
            title: t("accessToken.onceTip"),
            class: "mb-3"
          }),
          h(
            "code",
            {
              class: "block break-all rounded bg-(--el-fill-color-light) p-2"
            },
            token
          ),
          h("div", { class: "mt-4 text-right" }, [
            h(
              ElButton,
              {
                type: "primary",
                onClick: () => copyTokenText(token)
              },
              () => t("accessToken.copy")
            ),
            h(ElButton, { onClick: () => closeDialog(options, 0) }, () =>
              t("buttons.close")
            )
          ])
        ])
    };
    addDialog(options);
  };

  createFormRef.value = undefined;
  // 显式指定载荷泛型：ref 包装的实例类型无法从 getPayload 返回类型反推（TS 退化 unknown）
  const { beforeSure } = useDialogForm<Record<string, unknown>>({
    formRef: createFormRef,
    submit: payload =>
      personalAccessTokenApi.create<{ token?: string }>(payload),
    onSuccess: res => {
      const token = String(
        (res.data as { token?: string } | null | undefined)?.token ?? ""
      );
      openPlainToken(token);
      refresh();
    }
  });
  addDialog({
    title: t("accessToken.createDialogTitle"),
    width: dialogSize("md"),
    draggable: true,
    destroyOnClose: true,
    closeOnClickModal: false,
    sureBtnLoading: true,
    contentRenderer: () => h(AccessTokenCreateForm, { ref: createFormRef }),
    beforeSure
  });
}
