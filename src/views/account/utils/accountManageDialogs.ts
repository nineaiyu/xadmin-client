import type { useI18n } from "vue-i18n";
import type { useUserStoreHook } from "@/store/modules/user";
import { handleOperation, openDialogDrawer } from "@/components/RePlusPage";
import BindEmailOrPhone from "../components/BindEmailOrPhone.vue";
import ChangePassword from "../components/ChangePassword.vue";
import type { useApiAuth } from "./useApiAuth";
import { buildChangePasswordPayload } from "./changePasswordPayload";
import { confirmBindConflict } from "./confirmBindConflict";

/**
 * 账户管理弹层（自 useAccountManage 抽出）：绑定邮箱/手机与修改密码的
 * openDialogDrawer 装配，hook 只做状态注入与接线。
 */

type TFunction = ReturnType<typeof useI18n>["t"];
type AccountApi = ReturnType<typeof useApiAuth>["api"];
type UserStore = ReturnType<typeof useUserStoreHook>;

export function openBindEmailOrPhoneDialog({
  t,
  api,
  userinfoStore,
  category
}: {
  t: TFunction;
  api: AccountApi;
  userinfoStore: UserStore;
  category: string;
}) {
  openDialogDrawer({
    t,
    isAdd: false,
    title:
      category === "bind_email"
        ? t("userinfo.bindEmail")
        : t("userinfo.bindPhone"),
    rawRow: {
      form_type: category === "bind_email" ? "email" : "phone",
      verify_code: "",
      verify_token: undefined
    },
    rawColumns: [
      {
        label: t("userinfo.avatar"),
        prop: "avatar",
        valueType: "avatar"
      },
      {
        label: t("userinfo.username"),
        prop: "username",
        valueType: "input"
      },
      {
        label: t("userinfo.nickname"),
        prop: "nickname",
        valueType: "input"
      }
    ],
    props: { category },
    form: BindEmailOrPhone,
    saveCallback: ({ formData, done, closeLoading }) => {
      if (!confirmBindConflict(formData, t, closeLoading)) return;
      const rawData = {
        verify_token: formData.verify_token,
        verify_code: formData.verify_code
      };
      handleOperation({
        t,
        apiReq: api.bind(rawData),
        success() {
          userinfoStore.getUserInfo();
          done();
        },
        requestEnd() {
          closeLoading();
        }
      });
    }
  });
}

export function openChangePasswordDialog({
  t,
  api,
  userinfoStore
}: {
  t: TFunction;
  api: AccountApi;
  userinfoStore: UserStore;
}) {
  openDialogDrawer({
    t,
    isAdd: false,
    title: t("userinfo.changePassword"),
    rawRow: {
      old_password: "",
      new_password: "",
      sure_password: ""
    },
    form: ChangePassword,
    saveCallback: async ({ formData, done, closeLoading }) => {
      // 载荷口径：sure_password 即新密码（后端 resetPassword 契约只收
      // old_password + sure_password，服务端 set_password 取后者）；
      // formData.new_password 是表单本地校验字段，绝不出现在载荷里
      const rowData = await buildChangePasswordPayload(
        api,
        userinfoStore.username as string,
        formData
      );
      handleOperation({
        t,
        apiReq: api.resetPassword(rowData),
        success() {
          done();
        },
        requestEnd() {
          closeLoading();
        }
      });
    }
  });
}
