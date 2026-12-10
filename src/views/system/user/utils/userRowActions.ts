import { handleOperation } from "@/components/RePlusPage";
import { message } from "@/utils/message";
import { useUserStoreHook } from "@/store/modules/user";
import type { Ref, UnwrapNestedRefs } from "vue";
import type { useRouter } from "vue-router";
import type { useConfirm } from "@/hooks/useConfirm";
import type { userApi } from "@/api/identity/user";
import type { TokenInfo } from "@/api/auth";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";

type TFunction = ReturnType<typeof useI18n>["t"];

type RowActionDeps = {
  t: TFunction;
  api: UnwrapNestedRefs<typeof userApi>;
  tableRef: Ref;
  router: ReturnType<typeof useRouter>;
  confirm: ReturnType<typeof useConfirm>;
};

/** 基础行级动作：重置 MFA / 强制下线 / 单行发送通知 */
function createBasicRowActions({
  t,
  api,
  tableRef,
  router,
  confirm
}: RowActionDeps) {
  const refresh = () => tableRef.value.handleGetData();

  /** 重置 MFA：清除动态口令与 Passkey 绑定，用户下次登录需重新绑定 */
  function handleResetMfa(row: RecordType) {
    return handleOperation({
      t,
      apiReq: api.resetMfa(row.pk),
      success() {
        refresh();
      }
    });
  }

  /** 强制下线：吊销该用户全部会话（含 HTTP 令牌），需二次确认 */
  async function handleLogout(row: RecordType) {
    if (
      !(await confirm(
        t("systemOnline.forceLogoutConfirm", {
          name: row.username ?? row.pk
        })
      ))
    ) {
      return;
    }
    return handleOperation({
      t,
      apiReq: api.logout(row.pk, {}),
      success() {
        refresh();
      }
    });
  }

  /** 单行发送通知：跳转通知公告并预填收件人（与工具栏批量入口同参数口径） */
  function handleSendNotice(row: RecordType) {
    router.push({
      name: "SystemNotice",
      query: {
        notice_user: JSON.stringify([{ pk: row.pk, username: row.username }])
      }
    });
  }

  return { handleResetMfa, handleLogout, handleSendNotice };
}

/** 二次确认行级动作：邀请激活 / 模拟用户 */
function createConfirmedRowActions({
  t,
  api,
  tableRef,
  confirm
}: Omit<RowActionDeps, "router">) {
  const refresh = () => tableRef.value.handleGetData();

  /**
   * 邀请激活：发送/重发邀请邮件（重置为待激活 + 密码立即失效）——高危动作二次确认；
   * 已激活账号重发后原密码失效，需重新激活（后端状态机保证非 pending 不可再激活）。
   */
  function handleInvite(row: RecordType) {
    confirm(t("systemUser.inviteConfirm"), {
      title: t("systemUser.invite")
    }).then(ok => {
      if (ok)
        handleOperation({
          t,
          apiReq: api.invite(row.pk),
          success() {
            refresh();
          }
        });
    });
  }

  /**
   * 模拟用户：签发该用户的 token 并以其身份使用后台。
   * 高危动作二次确认（后端另有 impersonate 权限点 + 密码二次确认）；
   * 成功后 token 已换签，整页刷新以目标身份重建路由/权限/WS。
   */
  function handleImpersonate(row: RecordType) {
    confirm(t("systemUser.impersonateConfirm", { user: row.username }), {
      title: t("systemUser.impersonate")
    }).then(ok => {
      if (!ok) return;
      // 确认框无按钮 loading：收起抽屉后以常驻提示承接过程（成功后整页换身份，提示随刷新消失）
      const switching = message(t("systemUser.impersonating"), {
        type: "info",
        duration: 0
      });
      handleOperation({
        t,
        apiReq: api.impersonate(row.pk as string | number),
        showSuccessMsg: false,
        success(res) {
          // 换签目标身份 token 后整页刷新（switchIdentity 内部处理）
          if (res?.data) {
            useUserStoreHook().switchIdentity(res.data as TokenInfo);
          }
        },
        requestEnd() {
          switching.close();
        }
      });
    });
  }

  return { handleInvite, handleImpersonate };
}

/**
 * 用户行级动作装配（自 useUserRowHandlers 拆出）：路由与确认框由 hook 注入，
 * 五个动作的重置/强退/通知/邀请/模拟行为在此收敛，hook 只负责取用依赖。
 */
export function createUserRowActions(deps: RowActionDeps) {
  return {
    ...createBasicRowActions(deps),
    ...createConfirmedRowActions(deps)
  };
}
