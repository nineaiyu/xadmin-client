import type { Component } from "vue";
import type { RecordType } from "plus-pro-components";
import type { useI18n } from "vue-i18n";

import Role from "~icons/ri/admin-line";
import Avatar from "~icons/ri/user-3-fill";
import Password from "~icons/ri/lock-password-line";
import MailSendLine from "~icons/ri/mail-send-line";
import ShieldKeyhole from "~icons/ri/shield-keyhole-line";
import Message from "~icons/ri/message-fill";
import Tag from "~icons/ri/price-tag-3-line";
import Logout from "~icons/ri/logout-circle-r-line";
import Bell from "~icons/ri/notification-3-line";
import History from "~icons/ri/file-list-3-line";
import View from "~icons/ep/view";
import Impersonate from "~icons/ri/user-shared-line";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 动作语义色：danger 高危（中断会话/不可逆）、warning 需谨慎、primary 常规 */
export type UserActionType = "primary" | "warning" | "danger";

/** 面板内单个动作：页面级权限在构建期收敛，行级可用性由 disabled 判定 */
export interface UserActionItem {
  code: string;
  label: string;
  description?: string;
  icon: Component;
  type?: UserActionType;
  disabled?: (row: RecordType) => boolean;
  /** 执行中判定（即时写动作的加载环） */
  loading?: () => boolean;
  run: (row: RecordType) => void;
}

export interface UserActionGroup {
  key: string;
  title: string;
  actions: UserActionItem[];
}

/** 动作所需的页面权限键（与 getDefaultAuths 的声明同源） */
export interface UserActionAuth {
  logout?: boolean;
  upload?: boolean;
  resetPassword?: boolean;
  empower?: boolean;
  resetMfa?: boolean;
  preview?: boolean;
  imBinding?: boolean;
  invite?: boolean;
  changeHistory?: boolean;
  impersonate?: boolean;
}

/** 跨模块权限：通知创建与标签授予（非本页权限点，逐项单判） */
export interface UserActionFlags {
  sendNotice?: boolean;
  assignTags?: boolean;
}

export interface UserActionHandlers {
  resetPassword: (row: RecordType) => void;
  uploadAvatar: (row: RecordType) => void;
  resetMfa: (row: RecordType) => void;
  logout: (row: RecordType) => void;
  assignRoles: (row: RecordType) => void;
  preview: (row: RecordType) => void;
  invite: (row: RecordType) => void;
  sendNotice: (row: RecordType) => void;
  imBinding: (row: RecordType) => void;
  assignTags: (row: RecordType) => void;
  changeHistory: (row: RecordType) => void;
  impersonate: (row: RecordType) => void;
}

/** 动作收集：上下文类型收敛字面量，并剔除无权限（false/undefined）项 */
const collect = (
  ...items: Array<UserActionItem | false | undefined>
): UserActionItem[] =>
  items.filter((item): item is UserActionItem => Boolean(item));

/** busy 时禁用（与既有行级判据合并） */
const withBusy =
  (busy: (() => boolean) | undefined, base?: (row: RecordType) => boolean) =>
  (row: RecordType) =>
    Boolean(busy?.()) || Boolean(base?.(row));

/** 分组构建上下文（权限、跨模块开关、处理器与行级判据） */
type ActionContext = {
  t: TFunction;
  auth: UserActionAuth;
  flags: UserActionFlags;
  handlers: UserActionHandlers;
  /** 非超管不得操作超管账号（后端同口径拒绝） */
  superuserTargetBlocked: (row: RecordType) => boolean;
  currentUsername?: string;
  /** 抽屉内即时写动作执行中（重置 MFA / 强制下线）：行内动作转圈并禁用同组 */
  busy?: () => boolean;
};

/** 账号类动作：重置密码/二次验证/头像/下线/模拟 */
function accountActions(ctx: ActionContext): UserActionItem[] {
  const { t, auth, handlers, superuserTargetBlocked, currentUsername, busy } =
    ctx;
  return collect(
    auth.resetPassword && {
      code: "resetPassword",
      label: t("systemUser.resetPassword"),
      description: t("systemUser.resetPasswordTip"),
      icon: Password,
      disabled: superuserTargetBlocked,
      run: handlers.resetPassword
    },
    auth.resetMfa && {
      code: "resetMfa",
      label: t("systemUser.resetMfa"),
      description: t("systemUser.resetMfaTip"),
      icon: ShieldKeyhole,
      type: "warning",
      disabled: withBusy(busy, superuserTargetBlocked),
      loading: busy,
      run: handlers.resetMfa
    },
    auth.upload && {
      code: "upload",
      label: t("systemUser.editAvatar"),
      description: t("systemUser.editAvatarTip"),
      icon: Avatar,
      disabled: superuserTargetBlocked,
      run: handlers.uploadAvatar
    },
    auth.logout && {
      code: "logout",
      label: t("systemUser.logout"),
      description: t("systemUser.logoutTip"),
      icon: Logout,
      type: "danger",
      // 无在线会话时不可用（与行内按钮同一口径）
      disabled: withBusy(
        busy,
        (row: RecordType) =>
          superuserTargetBlocked(row) || Number(row?.online_count ?? 0) === 0
      ),
      loading: busy,
      run: handlers.logout
    },
    auth.impersonate && {
      code: "impersonate",
      label: t("systemUser.impersonate"),
      description: t("systemUser.impersonateTip"),
      icon: Impersonate,
      type: "warning",
      // 超管不可模拟（防提权）、停用账号无法使用、模拟自己无意义（后端同口径拒绝）
      disabled: withBusy(
        busy,
        (row: RecordType) =>
          Boolean(row?.is_superuser) ||
          row?.is_active === false ||
          (Boolean(currentUsername) && row?.username === currentUsername)
      ),
      run: handlers.impersonate
    }
  );
}

/** 授权类动作：角色分配与权限预览 */
function permissionActions(ctx: ActionContext): UserActionItem[] {
  const { t, auth, handlers, superuserTargetBlocked } = ctx;
  return collect(
    auth.empower && {
      code: "empower",
      label: t("systemUser.assignRoles"),
      description: t("systemUser.assignRolesTip"),
      icon: Role,
      disabled: superuserTargetBlocked,
      run: handlers.assignRoles
    },
    auth.preview && {
      code: "preview",
      label: t("systemUser.preview"),
      description: t("systemUser.previewTip"),
      icon: View,
      run: handlers.preview
    }
  );
}

/** 生命周期动作：邀请激活 */
function lifecycleActions(ctx: ActionContext): UserActionItem[] {
  const { t, auth, handlers, superuserTargetBlocked } = ctx;
  return collect(
    auth.invite && {
      code: "invite",
      label: t("systemUser.invite"),
      description: t("systemUser.inviteTip"),
      icon: MailSendLine,
      type: "warning",
      disabled: superuserTargetBlocked,
      run: handlers.invite
    }
  );
}

/** 协作类动作：通知/IM 绑定/标签（跨模块权限逐项单判） */
function collaborationActions(ctx: ActionContext): UserActionItem[] {
  const { t, auth, flags, handlers, superuserTargetBlocked } = ctx;
  return collect(
    flags.sendNotice && {
      code: "sendNotice",
      label: t("systemUser.sendNotice"),
      description: t("systemUser.sendNoticeTip"),
      icon: Bell,
      run: handlers.sendNotice
    },
    auth.imBinding && {
      code: "imBinding",
      label: t("systemUser.imBinding"),
      description: t("systemUser.imBindingTip"),
      icon: Message,
      disabled: superuserTargetBlocked,
      run: handlers.imBinding
    },
    flags.assignTags && {
      code: "tags",
      label: t("tag.assignTitle"),
      description: t("systemUser.tagsTip"),
      icon: Tag,
      run: handlers.assignTags
    }
  );
}

/** 记录类动作：变更历史 */
function recordActions(ctx: ActionContext): UserActionItem[] {
  const { t, auth, handlers } = ctx;
  return collect(
    auth.changeHistory && {
      code: "changeHistory",
      label: t("buttons.changeHistory"),
      description: t("systemUser.changeHistoryTip"),
      icon: History,
      run: handlers.changeHistory
    }
  );
}

/**
 * 用户管理动作清单：面板按分组渲染，权限缺失的动作与随之变空的分组一并剔除。
 * 纯函数便于用显隐矩阵单测覆盖（不依赖组件挂载）。
 */
export function buildUserActionGroups({
  t,
  auth,
  flags,
  currentUsername,
  currentUserIsSuperuser,
  handlers,
  busy
}: {
  t: TFunction;
  auth: UserActionAuth;
  flags: UserActionFlags;
  /** 当前登录用户名：模拟动作对「模拟自己」禁用（后端同样拒绝，前端前置提示） */
  currentUsername?: string;
  /** 当前登录人是否超管：非超管不得操作超管账号（后端同口径拒绝） */
  currentUserIsSuperuser?: boolean;
  handlers: UserActionHandlers;
  /** 即时写动作执行中（重置 MFA / 强制下线）：动作行转圈并禁用同组即时写 */
  busy?: () => boolean;
}): UserActionGroup[] {
  const superuserTargetBlocked = (row: RecordType) =>
    Boolean(row?.is_superuser) && !currentUserIsSuperuser;
  const ctx: ActionContext = {
    t,
    auth,
    flags,
    busy,
    handlers,
    superuserTargetBlocked,
    currentUsername
  };
  const groups: UserActionGroup[] = [
    {
      key: "account",
      title: t("systemUser.actionGroups.account"),
      actions: accountActions(ctx)
    },
    {
      key: "permission",
      title: t("systemUser.actionGroups.permission"),
      actions: permissionActions(ctx)
    },
    {
      key: "lifecycle",
      title: t("systemUser.actionGroups.lifecycle"),
      actions: lifecycleActions(ctx)
    },
    {
      key: "collaboration",
      title: t("systemUser.actionGroups.collaboration"),
      actions: collaborationActions(ctx)
    },
    {
      key: "record",
      title: t("systemUser.actionGroups.record"),
      actions: recordActions(ctx)
    }
  ];

  return groups.filter(group => group.actions.length > 0);
}
