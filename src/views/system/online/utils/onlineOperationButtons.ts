import type { Ref, UnwrapNestedRefs } from "vue";
import { handleOperation, type OperationProps } from "@/components/RePlusPage";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { message } from "@/utils/message";
import Logout from "~icons/ri/logout-circle-r-line";
import CloseCircle from "~icons/ep/circle-close";
import type { userOnlineApi } from "@/api/identity/online";
import type { useI18n } from "vue-i18n";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 在线会话页按钮装配的公共依赖（行内 / 工具栏共用） */
export type OnlineButtonsOptions = {
  t: TFunction;
  api: UnwrapNestedRefs<typeof userOnlineApi>;
  tableRef: Ref;
  auth: {
    destroy?: boolean;
    forceLogout?: boolean;
    batchForceLogout?: boolean;
  };
};

/**
 * 行内操作按钮：退出登录（按用户主键踢其全部会话）与强制下线。
 */
export function createOnlineOperationButtons({
  t,
  api,
  tableRef,
  auth
}: OnlineButtonsOptions): OperationProps {
  return {
    width: 240,
    buttons: [
      {
        text: t("systemUser.logout"),
        code: "delete",
        // 单会话下线的确认文案（默认「确定删除？」与语义不符）
        confirm: {
          title: row =>
            t("systemOnline.logoutConfirm", {
              name: row?.creator?.username ?? row?.creator?.pk ?? ""
            })
        },
        props: (row, button) => {
          return {
            ...button?._?.props,
            icon: useRenderIcon(Logout)
          };
        },
        update: true,
        // 保留内置「删除」按钮的排序位（-20）：show 返回布尔会让 Number(true)=1
        // 覆盖默认索引，按钮被排到「详情」（-10）之后，与全站顺序不一致
        index: -20,
        show: auth.destroy
      },
      {
        text: t("systemOnline.forceLogout"),
        code: "forceLogout",
        confirm: {
          title: row =>
            t("systemOnline.forceLogoutConfirm", {
              name: row.creator?.username ?? row.creator?.pk
            })
        },
        props: {
          type: "danger",
          icon: useRenderIcon(CloseCircle),
          link: true
        },
        onClick: ({ row, loading }) => {
          // detail pk 必须是用户主键（踢该用户全部会话）；
          // row.pk 是会话行主键（UserSession UUID），语义不同，不能回退兜底，creator 缺失时明确报错
          const userPk = row?.creator?.pk;
          if (userPk == null) {
            message(t("systemOnline.forceLogoutNoUser"), { type: "warning" });
            return;
          }
          loading.value = true;
          handleOperation({
            t,
            apiReq: api.forceLogout(userPk),
            success() {
              tableRef.value?.handleGetData();
            },
            requestEnd() {
              loading.value = false;
            }
          });
        },
        index: 5,
        show: auth.forceLogout
      }
    ]
  };
}
