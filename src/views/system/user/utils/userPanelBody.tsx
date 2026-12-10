import {
  defineComponent,
  h,
  reactive,
  watch,
  type PropType,
  type Ref,
  type UnwrapNestedRefs
} from "vue";
import type { useI18n } from "vue-i18n";
import { ReActionPanel, bindRowGroups } from "@/components/ReActionPanel";
import type { RecordType } from "plus-pro-components";
import type { userApi } from "@/api/identity/user";
import { buildUserActionGroups } from "./userActions";
import { buildUserMetaItems } from "./userPanel";
import { buildUserPanelSlots } from "./userPanelSlots";
import { fetchFreshRow } from "./freshRow";
import type { WithClosed } from "@/components/ReActionPanel";
import type {
  UserActionHandlers,
  UserActionAuth,
  UserActionFlags
} from "./userActions";

type TFunction = ReturnType<typeof useI18n>["t"];

/** 抽屉内容依赖（由 useUserPanel 注入；本工厂只负责渲染与就地刷新） */
export type UserPanelBodyDeps = {
  t: TFunction;
  api: UnwrapNestedRefs<typeof userApi>;
  auth: UserActionAuth;
  flags: UserActionFlags;
  handlers: UserActionHandlers;
  /** 即时写动作执行中的用户 pk：loading 判定 + 完成后刷新资料 */
  busyPk: Ref<string>;
  /** 当前登录用户名：模拟动作对「模拟自己」禁用（与页面装配同源） */
  currentUsername?: string;
  /** 当前登录人是否超管：非超管不得操作超管账号 */
  currentUserIsSuperuser?: boolean;
};

/**
 * 用户「管理」抽屉内容组件（行数据响应式）。
 *
 * 与普通快照抽屉的差异：重置 MFA / 强制下线**保持抽屉打开**（动作行显示加载环、
 * 同组即时写禁用），完成后按 `busyPk` 回落刷新资料卡——MFA 状态与在线数就地更新，
 * 避免用户以为操作未生效。
 */
export function createUserPanelBody(deps: UserPanelBodyDeps) {
  const {
    t,
    api,
    auth,
    flags,
    handlers,
    busyPk,
    currentUsername,
    currentUserIsSuperuser
  } = deps;
  return defineComponent({
    name: "UserPanelBody",
    props: {
      row: { type: Object as PropType<RecordType>, required: true },
      withClosed: {
        type: Function as PropType<WithClosed>,
        required: true
      }
    },
    setup(props) {
      // 抽屉内行数据与表格行解耦：动作完成后就地合并最新详情
      const detail = reactive<RecordType>({ ...props.row });

      const refreshDetail = async () => {
        const fresh = await fetchFreshRow(api, detail);
        Object.assign(detail, fresh);
      };

      // 即时写动作结束（busyPk 有值 → 空）：刷新资料卡（MFA / 在线状态）
      watch(busyPk, (value, previous) => {
        if (previous && !value) void refreshDetail();
      });

      return () => {
        const withClosed = props.withClosed;
        return h(
          ReActionPanel,
          {
            metaItems: buildUserMetaItems(detail, t),
            groups: bindRowGroups(
              buildUserActionGroups({
                t,
                auth,
                flags,
                currentUsername,
                currentUserIsSuperuser,
                busy: () => Boolean(busyPk.value),
                handlers: {
                  resetPassword: withClosed(handlers.resetPassword),
                  uploadAvatar: withClosed(handlers.uploadAvatar),
                  // 即时写动作保持抽屉：加载环 + 完成后资料就地刷新
                  resetMfa: handlers.resetMfa,
                  logout: handlers.logout,
                  // 模拟登录：成功后换身份整页跳转，撤回抽屉避免残留弹层
                  impersonate: withClosed(handlers.impersonate),
                  assignRoles: withClosed(handlers.assignRoles),
                  preview: withClosed(handlers.preview),
                  invite: withClosed(handlers.invite),
                  sendNotice: withClosed(handlers.sendNotice),
                  imBinding: withClosed(handlers.imBinding),
                  assignTags: withClosed(handlers.assignTags),
                  changeHistory: withClosed(handlers.changeHistory)
                }
              }),
              detail
            )
          },
          buildUserPanelSlots(detail, t)
        );
      };
    }
  });
}
