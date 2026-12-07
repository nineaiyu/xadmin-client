import { onMounted, ref, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import { useUserStoreHook } from "@/store/modules/user";
import { useApiAuth } from "./useApiAuth";
import { useAvatarUpload } from "./useAvatarUpload";
import {
  buildProfileColumns,
  createProfileUpdate
} from "./userProfileFormParts";

/** 资料页表单（列、更新、头像上传、选择项加载；列与更新见 userProfileFormParts.ts） */
export function useUserProfileForm(formRef: Ref) {
  const { t, te } = useI18n();
  const { api, auth } = useApiAuth();
  const userinfoStore = useUserStoreHook();
  const choicesDict = ref<RecordType>({});
  const userInfo = ref({
    username: "",
    nickname: "",
    avatar: "",
    phone: "",
    email: "",
    gender: 0,
    /** 服务端 userinfo 只读下发（人员维度回显），Profile 以标签展示 */
    posts: [] as string[]
  });

  const columns = buildProfileColumns(choicesDict, t, te);

  const getUserInfo = () => {
    userinfoStore.getUserInfo().then(res => {
      Object.assign(userInfo.value, res.data);
    });
  };
  onMounted(() => {
    getUserInfo();
    api.choices().then(res => {
      choicesDict.value = res.choices_dict;
    });
  });

  const { handleUpload } = useAvatarUpload({ api, onUploaded: getUserInfo });

  const handleUpdate = createProfileUpdate({
    formRef,
    t,
    api,
    onUpdated: getUserInfo
  });

  return {
    t,
    api,
    auth,
    columns,
    userInfo,
    choicesDict,
    userinfoStore,
    getUserInfo,
    handleUpload,
    handleUpdate
  };
}
