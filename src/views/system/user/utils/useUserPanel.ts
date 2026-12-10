import { h } from "vue";
import type { Ref, UnwrapNestedRefs } from "vue";
import type { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";
import type { userApi } from "@/api/identity/user";
import type { useTagAssign } from "@/views/system/components/useTagAssign";
import { handleShowChangeHistory } from "@/components/RePlusPage";
import { openManageDrawer } from "@/components/ReActionPanel";
import { hasAuth } from "@/router/utils";
import { useUserStoreHook } from "@/store/modules/user";
import { TAGGABLE_RESOURCE } from "@/api/system/tag";
import { fetchFreshRow } from "./freshRow";
import { openUserPreview } from "./userPreview";
import { createUserPanelBody } from "./userPanelBody";
import type { UserActionHandlers } from "./userActions";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 用户抽屉依赖：行级动作与弹窗编排由调用方注入（见 hook.tsx 装配顺序） */
type UserPanelDeps = {
  t: TFunction;
  api: UnwrapNestedRefs<typeof userApi>;
  auth: Record<string, boolean | undefined>;
  openTagDialog: ReturnType<typeof useTagAssign>["openTagDialog"];
  handlers: {
    handleResetMfa: (row: RecordType) => void;
    handleLogout: (row: RecordType) => void;
    handleSendNotice: (row: RecordType) => void;
    handleInvite: (row: RecordType) => void;
    handleImpersonate: (row: RecordType) => void;
  };
  handleReset: (row: RecordType) => void;
  handleUpload: (row: RecordType) => void;
  handleImBinding: (row: RecordType) => void;
  /** 角色授权入口由列装配模块提供，装配期晚于本模块 → 以 getter 延迟取用 */
  getHandleRoleRules: () => (row: RecordType) => void;
  /** 即时写动作执行中的用户 pk（重置 MFA / 强制下线） */
  busyPk: Ref<string>;
};

/**
 * 用户管理抽屉：行内头像/用户名与操作列「管理」共用入口。
 *
 * 内容由 userPanelBody 的响应式组件渲染：重置 MFA / 强制下线保持抽屉并显示
 * 加载环、完成后就地刷新资料卡；其余动作（弹窗 / 模拟登录）执行前先收起抽屉。
 */
export function useUserPanel({
  t,
  api,
  auth,
  openTagDialog,
  handlers,
  handleReset,
  handleUpload,
  handleImBinding,
  getHandleRoleRules,
  busyPk
}: UserPanelDeps) {
  const store = useUserStoreHook();
  const actionHandlers: UserActionHandlers = {
    resetPassword: handleReset,
    uploadAvatar: handleUpload,
    resetMfa: handlers.handleResetMfa,
    logout: handlers.handleLogout,
    assignRoles: row => getHandleRoleRules()(row),
    preview: row => openUserPreview({ t, row }),
    invite: handlers.handleInvite,
    sendNotice: handlers.handleSendNotice,
    imBinding: handleImBinding,
    assignTags: row => openTagDialog({ resource: TAGGABLE_RESOURCE.user, row }),
    changeHistory: row => handleShowChangeHistory({ t, api, row }),
    impersonate: handlers.handleImpersonate
  };
  const UserPanelBody = createUserPanelBody({
    t,
    api,
    auth,
    flags: {
      sendNotice: hasAuth("create:SystemNotice"),
      assignTags: hasAuth("assign:Tag")
    },
    handlers: actionHandlers,
    busyPk,
    currentUsername: store.username,
    currentUserIsSuperuser: store.is_superuser
  });

  async function openUserPanel(rawRow: RecordType) {
    // 「管理」抽屉原用行快照；先取详情合并，避免展示过期角色/状态。
    const row = await fetchFreshRow(api, rawRow);
    openManageDrawer({
      title: t("systemUser.manageUser", { user: row.username }),
      render: ({ withClosed }) => h(UserPanelBody, { row, withClosed })
    });
  }

  return { openUserPanel };
}
