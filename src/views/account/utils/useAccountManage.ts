import { useI18n } from "vue-i18n";
import { useUserStoreHook } from "@/store/modules/user";
import { useApiAuth } from "./useApiAuth";
import { useBindAvailability } from "./useBindAvailability";
import {
  openBindEmailOrPhoneDialog,
  openChangePasswordDialog
} from "./accountManageDialogs";

/** 账户管理（绑定邮箱/手机、修改密码）；弹层装配见 accountManageDialogs.ts */
export function useAccountManage() {
  const { t } = useI18n();
  const { api, auth } = useApiAuth();
  const userinfoStore = useUserStoreHook();
  const { bindAvailability } = useBindAvailability();

  const handleBindEmailOrPhone = (category: string) => {
    openBindEmailOrPhoneDialog({ t, api, userinfoStore, category });
  };

  const handleChangePassword = () => {
    openChangePasswordDialog({ t, api, userinfoStore });
  };

  return {
    t,
    api,
    auth,
    userinfoStore,
    bindAvailability,
    handleChangePassword,
    handleBindEmailOrPhone
  };
}
