<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import SendIcon from "~icons/ep/promotion";
import AiIcon from "~icons/ep/cpu";
import BellIcon from "~icons/ep/bell";
import BellFilledIcon from "~icons/ep/bell-filled";
import GroupIcon from "~icons/ep/user-filled";
import PlusIcon from "~icons/ep/plus";
import {
  type ChatAttachmentKind,
  type ChatMessageItem,
  type ChatPeer,
  type ChatRoomItem
} from "@/extensions/message/api/chat";
import MessageThreadPanel from "@/components/MessageThreadPanel";
import MessageTimeDivider from "@/components/MessageTimeDivider";
import AiStreamingBubble from "@/components/AiStreamingBubble";
import { useListAppendAnimation } from "@/hooks/useListAppendAnimation";
import { useChatMention } from "../hooks/useChatMention";
import { useChatRoomHeader } from "../hooks/useChatRoomHeader";
import { useChatHeaderActions } from "../hooks/useChatHeaderActions";
import { useChatComposer } from "../hooks/useChatComposer";
import MessageBubble from "./MessageBubble.vue";
import ChatComposerToolbar from "./ChatComposerToolbar.vue";

/**
 * 右栏：会话头部 + 消息区（时间分组 / 向上加载 / 新消息悬浮条 / AI 流式气泡）+ 输入区。
 * 面板骨架（头部 / 消息列表壳 / 悬浮条 / 输入区容器）收敛于 MessageThreadPanel，
 * 与助手页 AiChatPanel 同一套壳；本组件只组装聊天室域内能力。
 *
 * 输入区约定：Enter 发送、Shift+Enter 换行；`@` 触发在线成员联想；工具条支持表情包
 * 插入（光标处）；AI 会话支持 `/kb 问题` 走知识库问答；头部可开关桌面通知（全站生效）。
 *
 * 头部文案 / 头部动作 / 输入区行为分别收敛在 hooks/useChatRoomHeader.ts、
 * hooks/useChatHeaderActions.ts、hooks/useChatComposer.ts（行数门禁抽出）。
 */

const props = defineProps<{
  room: ChatRoomItem | null;
  groups: Array<
    | { type: "divider"; key: string; label: string }
    | { type: "message"; key: string; item: ChatMessageItem }
  >;
  mine: (_item: ChatMessageItem) => boolean;
  contacts: ChatPeer[];
  aiEnabled: boolean;
  aiHint: string;
  loading: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  /** 首屏历史加载失败：空态文案不能与「确实没有消息」混用 */
  loadFailed?: boolean;
  /** AI 流式回答（SSE）：roomId 为归属会话，reasoning/content 为已到达增量 */
  streaming: { roomId: number; content: string; reasoning: string } | null;
  connected: boolean;
  /** WS 4403：无聊天室权限，停止显示“连接中” */
  denied?: boolean;
  pendingCount: number;
  isNarrow: boolean;
  /** 附件上传中（禁用重复触发） */
  uploading: boolean;
  /** 当前登录用户主键（表情回应徽标高亮自己的回应） */
  mePk: number;
}>();

const emit = defineEmits<{
  send: [string];
  /** 附件消息：文件 + 种类（image/video/audio/file，文件入口按 MIME 分流），上传与发送由父级驱动 */
  sendAttachment: [File, ChatAttachmentKind];
  recall: [ChatMessageItem];
  resend: [ChatMessageItem];
  /** 表情回应切换（chat_reaction 上行，全量回应表由广播帧回写） */
  react: [ChatMessageItem, string];
  loadMore: [];
  scroll: [];
  scrollToBottom: [];
  scroller: [HTMLElement | null];
  toggleSidebar: [];
  /** 停止生成（中断进行中的 AI 流式响应） */
  stopStream: [];
  /** 群信息变更（改名 / 成员增减）后回传最新会话行 */
  roomChanged: [ChatRoomItem];
  /** 退出群聊成功（携带被退出的会话主键） */
  left: [number];
  /** AI 房间「新对话」：清空房间消息（父级调接口并重载） */
  newAiConversation: [];
}>();

const { t } = useI18n();
const draft = ref("");
const inputWrap = ref<HTMLElement | null>(null);

/** 标题 / 副标题 / 输入占位与房间类型判定（口径见 hooks/useChatRoomHeader.ts） */
const { isAiRoom, isGroupRoom, title, subtitle, placeholder } =
  useChatRoomHeader({
    room: computed(() => props.room),
    contacts: computed(() => props.contacts),
    aiHint: () => props.aiHint
  });

/** `@` 成员联想（候选口径与选中替换见 hooks/useChatMention.ts，行数门禁抽出） */
const mention = useChatMention({
  draft,
  room: computed(() => props.room),
  contacts: computed(() => props.contacts)
});
const { mentionCandidates, mentionIndex, insertMention } = mention;

/** 流式气泡归属当前会话才渲染（切会话后残留的流不显示） */
const activeStreaming = computed(() =>
  props.streaming && props.streaming.roomId === props.room?.id
    ? props.streaming
    : null
);

/** 输入区行为：光标处插入 / Enter 发送 / 切会话清空草稿（见 hooks/useChatComposer.ts） */
const { insertEmoji, insertAiCommand, submit, onComposerKeydown } =
  useChatComposer({
    draft,
    inputWrap,
    roomId: () => props.room?.id,
    isStreaming: computed(() => Boolean(activeStreaming.value)),
    mention,
    onSend: content => emit("send", content)
  });

/** 附件入口按权限点收敛（上传走文件中心策略，服务端同样 fail-closed）；
 *  入口与隐藏选择器见 ChatComposerToolbar（行数门禁抽出） */
const canUploadAttachment = computed(() => hasAuth("upload:ChatMessage"));

/** 头部动作：群成员面板 / AI「新对话」/ 桌面通知（见 hooks/useChatHeaderActions.ts） */
const {
  canViewMembers,
  canClearAi,
  desktopOn,
  toggleDesktopNotify,
  onNewAiConversation,
  openMembersDialog
} = useChatHeaderActions({
  room: () => props.room,
  onNewAiConversation: () => emit("newAiConversation"),
  onRoomChanged: next => emit("roomChanged", next),
  onLeft: roomId => emit("left", roomId)
});

/** 新增消息的进入动画标记：仅「尾部追加」播一次（切会话整批替换 / 加载更早不播） */
const { isFresh } = useListAppendAnimation(() =>
  props.groups.map(row => row.key)
);
</script>

<template>
  <MessageThreadPanel
    :title="title"
    title-testid="chat-room-title"
    :subtitle="subtitle"
    :toggle-label="t('chat.sessions')"
    :is-narrow="isNarrow"
    list-testid="chat-messages"
    skeleton-testid="chat-history-skeleton"
    :skeleton-visible="loading && !groups.length"
    :history-bar-visible="Boolean(room) && groups.length > 0"
    :has-more="hasMore"
    :loading-more="loadingMore"
    :empty-visible="
      Boolean(room) && !groups.length && !loading && !activeStreaming
    "
    :empty-text="loadFailed ? t('chat.historyFailed') : t('chat.emptyMessages')"
    :pending-count="pendingCount"
    @toggle="emit('toggleSidebar')"
    @scroll="emit('scroll')"
    @load-more="emit('loadMore')"
    @ready="emit('scroller', $event)"
    @jump-to-latest="emit('scrollToBottom')"
  >
    <template #title-extras>
      <el-icon v-if="isAiRoom" class="text-(--el-color-primary)">
        <component :is="useRenderIcon(AiIcon)" />
      </el-icon>
      <el-tag v-if="denied" size="small" type="danger">
        {{ t("chat.noPermission") }}
      </el-tag>
      <el-tag v-else-if="!connected" size="small" type="warning">
        {{ t("chat.connecting") }}
      </el-tag>
    </template>

    <template #actions>
      <el-button
        v-if="isAiRoom && canClearAi"
        link
        data-testid="chat-ai-new-conversation"
        :aria-label="t('ai.newConversation')"
        :title="t('ai.newConversation')"
        :icon="useRenderIcon(PlusIcon)"
        @click="onNewAiConversation"
      />
      <el-button
        v-if="isGroupRoom && canViewMembers"
        link
        data-testid="chat-group-members"
        :aria-label="t('chat.groupMembers')"
        :title="t('chat.groupMembers')"
        :icon="useRenderIcon(GroupIcon)"
        @click="openMembersDialog"
      />
      <el-tooltip
        :content="
          desktopOn ? t('chat.desktopNotifyOn') : t('chat.desktopNotifyOff')
        "
        placement="bottom"
      >
        <el-button
          link
          data-testid="chat-desktop-notify"
          :aria-label="t('chat.desktopNotify')"
          :icon="useRenderIcon(desktopOn ? BellFilledIcon : BellIcon)"
          :class="
            desktopOn
              ? 'text-(--el-color-primary)'
              : 'text-(--el-text-color-secondary)'
          "
          @click="toggleDesktopNotify"
        />
      </el-tooltip>
    </template>

    <template v-for="row in groups" :key="row.key">
      <MessageTimeDivider v-if="row.type === 'divider'" :label="row.label" />
      <MessageBubble
        v-else
        :item="row.item"
        :mine="mine(row.item)"
        :me-pk="mePk"
        :fresh="isFresh(row.key)"
        @recall="emit('recall', $event)"
        @resend="emit('resend', $event)"
        @react="(item, emoji) => emit('react', item, emoji)"
      />
    </template>

    <!-- AI 流式回答气泡（SSE 增量逐字上屏；思考增量到达后先展示思考面板） -->
    <AiStreamingBubble
      v-if="activeStreaming"
      :reasoning="activeStreaming.reasoning"
      :content="activeStreaming.content"
      testid="chat-streaming"
      stop-testid="chat-stream-stop"
      :stop-label="t('chat.stopGenerating')"
      show-name
      :name-label="t('chat.aiAssistant')"
      @stop="emit('stopStream')"
    />

    <template #composer>
      <div
        v-if="mentionCandidates.length"
        class="mb-2 rounded border border-solid border-(--divider) p-1"
        role="listbox"
        aria-label="@"
      >
        <div
          v-for="(peer, index) in mentionCandidates"
          :key="peer.pk"
          class="sidebar-item cursor-pointer rounded px-2 py-1 text-sm"
          :class="{
            'bg-(--el-fill-color-light)': index === mentionIndex
          }"
          role="option"
          :aria-selected="index === mentionIndex"
          @click="insertMention(peer)"
        >
          {{ peer.nickname || peer.username }}
          <span class="ml-1 text-xs text-(--el-text-color-secondary)"
            >@{{ peer.username }}</span
          >
        </div>
      </div>

      <!-- data-testid 挂原生 div：Element Plus 的 el-input（textarea 形态）不保证属性透传到内部 textarea -->
      <div ref="inputWrap" data-testid="chat-input">
        <ChatComposerToolbar
          :can-upload="canUploadAttachment"
          :disabled="!room || uploading"
          :uploading="uploading"
          :show-ai-commands="isAiRoom && Boolean(aiEnabled)"
          @emoji="insertEmoji"
          @ai-command="insertAiCommand"
          @send-attachment="(file, kind) => emit('sendAttachment', file, kind)"
        />
        <el-input
          v-model="draft"
          type="textarea"
          :autosize="{ minRows: 2, maxRows: 4 }"
          :placeholder="placeholder"
          :disabled="!room"
          @keydown="onComposerKeydown"
        />
      </div>
      <div class="mt-2 flex-bc">
        <div class="text-xs text-(--el-text-color-secondary)">
          <span v-if="activeStreaming">{{ t("chat.streamingHint") }}</span>
          <span v-else-if="uploading">{{ t("chat.uploading") }}</span>
          <span v-else-if="isAiRoom && aiEnabled">{{ aiHint }}</span>
          <span v-else>{{ t("chat.enterHint") }}</span>
        </div>
        <el-button
          type="primary"
          :icon="useRenderIcon(SendIcon)"
          :disabled="!room || !draft.trim() || Boolean(activeStreaming)"
          :title="activeStreaming ? t('chat.streamingHint') : undefined"
          data-testid="chat-send"
          @click="submit"
        >
          {{ t("chat.send") }}
        </el-button>
      </div>
    </template>
  </MessageThreadPanel>
</template>
