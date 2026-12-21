import { computed, type ComputedRef } from "vue";
import { useI18n } from "vue-i18n";
import type { ChatPeer, ChatRoomItem } from "@/extensions/message/api/chat";

/**
 * 会话头部文案（自 ChatWindow 抽出，行数门禁）：标题 / 副标题 / 输入占位。
 *
 * 口径：AI 会话走 aiHint（后端下发的完整提示，含 `/kb` `/do` 用法，空时回落本地提示），
 * 群聊显示成员数，公共聊天室显示在线人数，单聊显示对方在线态；其余用语言包词条兜底。
 */
export function useChatRoomHeader(deps: {
  room: ComputedRef<ChatRoomItem | null>;
  contacts: ComputedRef<ChatPeer[]>;
  aiHint: () => string;
}) {
  const { t } = useI18n();

  const isAiRoom = computed(() => deps.room.value?.room_type === "ai");
  const isGroupRoom = computed(() => deps.room.value?.room_type === "group");

  const title = computed(() => {
    const room = deps.room.value;
    if (!room) return t("chat.selectRoom");
    if (isAiRoom.value) return t("chat.aiAssistant");
    if (room.room_type === "public") return t("chat.publicRoom");
    if (isGroupRoom.value) return room.name || t("chat.groupMembers");
    return room.peer?.nickname || room.peer?.username || t("chat.unknownUser");
  });

  const subtitle = computed(() => {
    const room = deps.room.value;
    if (!room) return "";
    if (isAiRoom.value) return deps.aiHint() || t("chat.aiRoomHint");
    if (room.room_type === "public") {
      const onlineCount = deps.contacts.value.filter(
        item => item.online
      ).length;
      return t("chat.onlineCount", { count: onlineCount });
    }
    if (isGroupRoom.value)
      return t("chat.groupMemberCount", { count: room.member_count ?? 0 });
    return room.peer?.online ? t("chat.online") : t("chat.offline");
  });

  const placeholder = computed(() =>
    isAiRoom.value
      ? deps.aiHint() || t("chat.aiPlaceholder", { command: "/kb" })
      : t("chat.inputPlaceholder")
  );

  return { isAiRoom, isGroupRoom, title, subtitle, placeholder };
}
