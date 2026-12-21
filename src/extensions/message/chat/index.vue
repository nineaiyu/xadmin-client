<script lang="ts" setup>
import {
  onActivated,
  onDeactivated,
  onMounted,
  onUnmounted,
  ref,
  watch
} from "vue";
import { useI18n } from "vue-i18n";
import { useRoute } from "vue-router";
import { message } from "@/utils/message";
import { useConfirm } from "@/hooks/useConfirm";
import { useFullHeightPanel } from "@/hooks/useFullHeightPanel";
import {
  chatApi,
  type ChatMessageItem,
  type ChatRoomItem
} from "@/extensions/message/api/chat";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { useChat } from "./hooks/useChat";
import { ReNavDrawer } from "@/components/ReNavDrawer";
import ChatSidebar from "./components/ChatSidebar.vue";
import ChatWindow from "./components/ChatWindow.vue";

/**
 * 聊天室：微信式两栏布局。
 *
 * 左栏 = 会话（公共聊天室 / AI 助手 / 私聊，未读红点）+ 最近在线联系人；
 * 右栏 = 消息气泡 + 输入区。窄屏（<768px）左栏折叠为抽屉。
 *
 * 路由/keep-alive 依赖组件名 `Chat`（user store 的通知点击跳本页）。
 */
defineOptions({
  name: "Chat"
});

const { t } = useI18n();
const route = useRoute();
const chat = useChat();
const confirm = useConfirm();
const drawerVisible = ref(false);
/** 面板高度与窄屏折叠：与 AI 助手页同一口径（视口实测，标签栏显隐 / 窗口
 *  尺寸变化都自适应），替代 calc(100vh - 164px) 魔数 */
const { pageRef, panelHeight, panelMinHeight, isNarrow } = useFullHeightPanel();

/** 站内信通知点击跳转时会带 `?room=<id>`：定位到目标会话 */
function applyRouteRoom() {
  const roomId = Number(route.query.room ?? 0);
  if (roomId && chat.rooms.value.some(item => item.id === roomId)) {
    chat.activate(roomId);
  }
}

/** 在线态轮询（30s）：联系人进出与私聊对端在线点按此粒度刷新 */
let presenceTimer: number | undefined;

function refreshPresence() {
  chat.roomState.loadContacts();
  chat.roomState.loadRooms();
}

function startPresencePolling() {
  stopPresencePolling();
  presenceTimer = window.setInterval(refreshPresence, 30_000);
}

function stopPresencePolling() {
  if (presenceTimer) {
    window.clearInterval(presenceTimer);
    presenceTimer = undefined;
  }
}

/** keep-alive 首挂载会连续触发 mounted 与 activated：首轮 activated 不重复拉取 */
let skipFirstActivated = false;

onMounted(async () => {
  skipFirstActivated = true;
  await Promise.all([
    chat.roomState.loadRooms(),
    chat.roomState.loadContacts()
  ]);
  applyRouteRoom();
  chat.connect();
  startPresencePolling();
});

watch(() => route.query.room, applyRouteRoom);

onActivated(() => {
  // keep-alive 返回聊天页：刷新在线态并重连（离开时已在 onDeactivated 断开）
  if (skipFirstActivated) {
    skipFirstActivated = false;
    return;
  }
  refreshPresence();
  if (!chat.connected.value) chat.connect();
  startPresencePolling();
});

onDeactivated(() => {
  // keep-alive 只触发 deactivated，不触发 onUnmounted：必须在这里停轮询/断 WS，
  // 否则离开聊天页后仍在后台收消息并标记已读
  stopPresencePolling();
  chat.disconnect();
});

onUnmounted(() => {
  stopPresencePolling();
});

function selectRoom(roomId: number) {
  chat.activate(roomId);
  if (isNarrow.value) drawerVisible.value = false;
}

async function openPrivate(peerPk: number) {
  const { ok, detail } = await chat.roomState.openPrivate(peerPk);
  if (ok) {
    if (isNarrow.value) drawerVisible.value = false;
  } else if (detail) {
    message(String(detail), { type: "warning" });
  }
}

/** 新建群聊成功：并入列表并选中新群 */
function createdGroup(room: ChatRoomItem) {
  chat.roomState.upsertRoom(room);
  chat.activate(room.id);
  if (isNarrow.value) drawerVisible.value = false;
}

/** 群改名 / 成员增减后同步列表行（成员数、群名） */
function groupChanged(room: ChatRoomItem) {
  chat.roomState.upsertRoom(room);
}

/** AI 房间「新对话」：清空房间消息并重载（多轮上下文隔离） */
async function newAiConversation() {
  const room = chat.activeRoom.value;
  if (!room) return;
  const res = await chatApi.clearAi().catch(normalizeError);
  if (!isSuccess(res)) {
    message(
      String((res as { detail?: string }).detail || t("results.failed")),
      {
        type: "warning"
      }
    );
    return;
  }
  chat.messages.value.splice(0, chat.messages.value.length);
  chat.loadHistory(room.id);
  message(t("ai.newConversationDone"), { type: "success" });
}

/** 退出群聊成功：刷新列表，当前会话已失效时切到首个会话 */
async function groupLeft(roomId: number) {
  await chat.roomState.loadRooms();
  if (
    chat.activeRoomId.value === roomId ||
    !chat.rooms.value.some(item => item.id === chat.activeRoomId.value)
  ) {
    chat.activate(chat.rooms.value[0]?.id ?? 0);
  }
}

function submit(content: string) {
  if (chat.activeRoom.value?.room_type === "ai") chat.sendAi(content);
  else chat.send(content);
}

async function recall(item: ChatMessageItem) {
  if (
    !(await confirm(t("chat.recallConfirm"), {
      danger: true,
      draggable: true
    }))
  ) {
    return;
  }
  await chat.recall(item);
}
</script>

<template>
  <div
    ref="pageRef"
    class="chat-page app-pane flex overflow-hidden"
    :style="{ height: `${panelHeight}px`, minHeight: `${panelMinHeight}px` }"
    data-testid="chat-page"
  >
    <ChatSidebar
      v-if="!isNarrow"
      class="w-70 shrink-0"
      :rooms="chat.rooms.value"
      :contacts="chat.contacts.value"
      :active-room-id="chat.activeRoomId.value"
      :ai-enabled="chat.roomState.aiEnabled.value"
      :ai-hint="chat.roomState.aiHint.value"
      :loading="chat.roomState.loadingRooms.value"
      :loading-contacts="chat.roomState.loadingContacts.value"
      :load-error="chat.roomState.roomsError.value"
      @select="selectRoom"
      @open-private="openPrivate"
      @refresh-contacts="chat.roomState.loadContacts()"
      @retry-rooms="chat.roomState.loadRooms()"
      @created="createdGroup"
    />

    <ReNavDrawer v-model="drawerVisible" :narrow="isNarrow">
      <ChatSidebar
        :rooms="chat.rooms.value"
        :contacts="chat.contacts.value"
        :active-room-id="chat.activeRoomId.value"
        :ai-enabled="chat.roomState.aiEnabled.value"
        :ai-hint="chat.roomState.aiHint.value"
        :loading="chat.roomState.loadingRooms.value"
        :loading-contacts="chat.roomState.loadingContacts.value"
        :load-error="chat.roomState.roomsError.value"
        @select="selectRoom"
        @open-private="openPrivate"
        @refresh-contacts="chat.roomState.loadContacts()"
        @retry-rooms="chat.roomState.loadRooms()"
        @created="createdGroup"
      />
    </ReNavDrawer>

    <ChatWindow
      class="grow"
      :room="chat.activeRoom.value"
      :groups="chat.messageGroups.value"
      :mine="chat.isMine"
      :contacts="chat.contacts.value"
      :ai-enabled="chat.roomState.aiEnabled.value"
      :ai-hint="chat.roomState.aiHint.value"
      :loading="chat.loadingHistory.value"
      :has-more="chat.hasMore.value"
      :loading-more="chat.loadingMore.value"
      :load-failed="chat.loadFailed.value"
      :streaming="chat.streaming.value"
      :connected="chat.connected.value"
      :denied="chat.denied.value"
      :pending-count="chat.pendingCount.value"
      :is-narrow="isNarrow"
      :uploading="chat.uploading.value > 0"
      :me-pk="chat.me.value.pk"
      @send="submit"
      @send-attachment="chat.sendAttachment"
      @recall="recall"
      @resend="chat.resend"
      @react="chat.toggleReaction"
      @stop-stream="chat.abortStream"
      @load-more="chat.loadMore"
      @scroll="chat.onScroll"
      @scroll-to-bottom="chat.scrollToBottom"
      @scroller="chat.setScroller"
      @toggle-sidebar="drawerVisible = true"
      @room-changed="groupChanged"
      @left="groupLeft"
      @new-ai-conversation="newAiConversation"
    />
  </div>
</template>
