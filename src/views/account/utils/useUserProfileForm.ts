import { onMounted, ref, type Ref } from "vue";
import { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import { useUserStoreHook } from "@/store/modules/user";
import { normalizeError } from "@/utils/apiError";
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

  /** 资料回刷失败：页面给错误态与重试入口（表单全空时无从判断是「空资料」还是「没拉到」） */
  const userInfoFailed = ref(false);

  const getUserInfo = async () => {
    try {
      const res = await userinfoStore.getUserInfo();
      Object.assign(userInfo.value, res.data);
      userInfoFailed.value = false;
    } catch {
      // 失败保留既有回显：清空会被误读为「资料被清空」，重试仍用同一入口
      userInfoFailed.value = true;
    }
  };
  onMounted(() => {
    getUserInfo();
    // 选择项字典属附加数据：异常经 normalizeError 归一（提示由 http 拦截器统一给），
    // 且业务码失败的信封里没有 choices_dict —— 必须落回空字典，否则列定义里的
    // options 计算（choicesDict["gender"]）会在渲染期取 undefined 的键而崩掉资料页
    api
      .choices()
      .then(res => {
        choicesDict.value = res?.choices_dict ?? {};
      })
      .catch(normalizeError);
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
    userInfoFailed,
    getUserInfo,
    handleUpload,
    handleUpdate
  };
}
