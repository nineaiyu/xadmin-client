import { computed, h, ref } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessageBox } from "element-plus";
import { hasAuth } from "@/router/utils";
import {
  addDialog,
  closeDialog,
  type DialogOptions
} from "@/components/ReDialog";
import { dialogSize } from "@/components/ReDialog/size";
import { message } from "@/utils/message";
import {
  desktopNotifyEnabled,
  disableDesktopNotify,
  enableDesktopNotify,
  isDesktopNotifySupported
} from "@/utils/desktopNotify";
import type { ChatRoomItem } from "@/extensions/message/api/chat";
import ChatGroupMembersPanel from "../components/ChatGroupMembersPanel.vue";

/**
 * 会话头部动作（自 ChatWindow 抽出，行数门禁）：群成员面板、AI「新对话」、
 * 桌面通知开关。权限点判定与弹层装配收在这里，组件只消费返回的动作与状态。
 */
export function useChatHeaderActions(deps: {
  room: () => ChatRoomItem | null;
  onNewAiConversation: () => void;
  onRoomChanged: (room: ChatRoomItem) => void;
  onLeft: (roomId: number) => void;
}) {
  const { t } = useI18n();

  /** 群成员列表是独立能力：无 members:ChatRoom 时不渲染入口（服务端同样 fail-closed） */
  const canViewMembers = computed(() => hasAuth("members:ChatRoom"));
  const canClearAi = computed(() => hasAuth("clear:ChatRoom"));
  const desktopOn = ref(desktopNotifyEnabled());

  /** 桌面通知开关（全站生效）：开启时按需申请权限，拒绝则保持关闭并提示 */
  async function toggleDesktopNotify() {
    if (desktopOn.value) {
      disableDesktopNotify();
      desktopOn.value = false;
      return;
    }
    if (!isDesktopNotifySupported()) {
      message(t("chat.desktopNotifyUnsupported"), { type: "warning" });
      return;
    }
    const enabled = await enableDesktopNotify();
    desktopOn.value = enabled;
    if (!enabled) {
      message(t("chat.desktopNotifyDenied"), { type: "warning" });
    }
  }

  /** AI 房间「新对话」：确认后由父级清空房间消息（多轮上下文隔离） */
  async function newAiConversation() {
    try {
      await ElMessageBox.confirm(
        t("chat.aiClearConfirm"),
        t("ai.newConversation"),
        {
          type: "warning",
          confirmButtonText: t("ai.newConversation"),
          cancelButtonText: t("buttons.cancel")
        }
      );
      deps.onNewAiConversation();
    } catch {
      // 取消/关闭：保留历史
    }
  }

  /** 打开群成员管理面板（弹层体系统一收敛：addDialog + 内容组件） */
  function openMembersDialog() {
    const room = deps.room();
    if (!room || !canViewMembers.value) return;
    const options: DialogOptions = {
      title: t("chat.groupMembers"),
      width: dialogSize("md"),
      destroyOnClose: true,
      hideFooter: true,
      closeOnClickModal: false,
      contentRenderer: () =>
        h(ChatGroupMembersPanel, {
          room,
          onRoomChanged: (next: ChatRoomItem) => deps.onRoomChanged(next),
          onLeft: (roomId: number) => deps.onLeft(roomId),
          // 面板底部自绘「关闭」按钮 emit close；弹窗体系统一由 closeDialog 收口
          onClose: () => closeDialog(options, 0)
        })
    };
    addDialog(options);
  }

  return {
    canViewMembers,
    canClearAi,
    desktopOn,
    toggleDesktopNotify,
    onNewAiConversation: newAiConversation,
    openMembersDialog
  };
}
