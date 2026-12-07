import { handleOperation, type OperationProps } from "@/components/RePlusPage";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { message } from "@/utils/message";
import CloseCircle from "~icons/ep/circle-close";
import type { OnlineButtonsOptions } from "./onlineOperationButtons";

/**
 * 工具栏批量强制下线（作用于勾选行，按用户去重）。
 */
export function createOnlineTableBarButtons({
  t,
  api,
  tableRef,
  auth
}: OnlineButtonsOptions): OperationProps {
  return {
    buttons: [
      {
        text: t("systemOnline.batchForceLogout"),
        code: "batchForceLogout",
        confirm: {
          title: t("systemOnline.batchForceLogoutConfirm")
        },
        props: {
          type: "danger",
          icon: useRenderIcon(CloseCircle),
          plain: true
        },
        onClick: ({ loading }) => {
          const pks = tableRef.value?.getSelectPks("pk") ?? [];
          if (!pks.length) {
            message(t("results.noSelectedData"), { type: "error" });
            return;
          }
          loading.value = true;
          handleOperation({
            t,
            apiReq: api.batchForceLogout(
              pks.map((pk: string | number) => String(pk))
            ),
            success() {
              tableRef.value?.handleGetData();
            },
            requestEnd() {
              loading.value = false;
            }
          });
        },
        show: auth.batchForceLogout
      }
    ]
  };
}
