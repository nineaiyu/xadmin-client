<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessageBox } from "element-plus";
import AiMessageBlock from "@/components/AiMessageBlock";
import ChatMessageAvatar from "@/components/ChatMessageAvatar";
import ChatSystemNotice from "@/components/ChatSystemNotice";
import ChatTextBubble from "@/components/ChatTextBubble";
import AiResultTable from "@/components/AiResultTable";
import MessageActionAttachments from "@/components/MessageActionAttachments";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import { copyText } from "@/utils/clipboard";
import ThumbUpIcon from "~icons/ri/thumb-up-line";
import ThumbDownIcon from "~icons/ri/thumb-down-line";
import { formatMessageTime, pickActionDrafts } from "@/utils/messageView";
import type { AiActionDraft, AiConsoleMessage } from "@/api/ai/ai";
import AiNlCard from "./AiNlCard.vue";

/**
 * 助手页单条消息：用户气泡靠右 / 系统提示居中 / AI 回复（思考 + 正文 + 出处
 * 与内嵌卡片）靠左。AI 块统一走 AiMessageBlock（与聊天室同一套布局）；
 * 动作草稿卡与只读结果表收敛于 MessageActionAttachments（聊天室同一套渲染）；
 * NL 卡片与动作卡片的可操作性由父级按「是否为最新 assistant 消息」判定。
 *
 * 消息级操作：用户消息可编辑重发（截断该条及之后重新发送）；assistant 消息
 * 可复制、删除、点赞/点踩；最新回答支持替换式重新生成（截断后重发提问）。
 */
type ExecuteResult = { ok: boolean; pending?: boolean; detail?: string };

const props = defineProps<{
  item: AiConsoleMessage;
  runnable: boolean;
  nlRunnable: boolean;
  nlRunning: boolean;
  actionExecutor: (_draft: AiActionDraft) => Promise<ExecuteResult>;
  /** 新增行进入动画标记（尾部追加场景由宿主判定，见 hooks/useListAppendAnimation） */
  fresh?: boolean;
  /** 生成中禁用重试，避免并发流 */
  retryDisabled?: boolean;
  /** 删除/截断操作进行中（父级防并发） */
  managing?: boolean;
}>();

const emit = defineEmits<{
  runNl: [dsl: object];
  retry: [];
  /** 替换式重新生成（截断该回答前的提问并重发） */
  regenerate: [];
  /** 删除单条消息 */
  remove: [];
  /** 编辑重发（截断该用户消息及之后并发送新内容） */
  editResend: [text: string];
  /** 回答反馈：up / down / 空（取消） */
  feedback: [value: "" | "up" | "down"];
}>();

const { t } = useI18n();

const isUser = computed(() => props.item.role === "user");
const isSystem = computed(() => props.item.role === "system");
const sources = computed(() => props.item.extra?.sources ?? []);
const nlResult = computed(() => props.item.extra?.nl ?? null);
const runResult = computed(() => props.item.extra?.nl_run ?? null);
/** 该消息是否带可执行卡片（NL 运行 / 动作草稿 / 执行结果）：用于提示“仅最新可执行” */
const hasExecutable = computed(
  () =>
    Boolean(nlResult.value || runResult.value) ||
    pickActionDrafts(props.item.extra ?? {}).length > 0
);
/** 中断/失败消息可重试（发前一条用户提问） */
const retryable = computed(() =>
  Boolean(
    props.item.extra?.partial || (isSystem.value && props.item.extra?.error)
  )
);
/** 反馈态（仅 assistant 消息有意义） */
const feedback = computed(() => props.item.feedback ?? "");

/** 时间标签走公共格式化口径（与聊天室消息同源） */
const timeLabel = computed(() => formatMessageTime(props.item.created_time));

/** 复制回答正文（与全站复制同一出口与提示口径） */
function copyAnswer() {
  copyText(props.item.content || "");
}

/** 点赞/点踩：再点同键取消 */
function toggleFeedback(value: "up" | "down") {
  emit("feedback", feedback.value === value ? "" : value);
}

/** 编辑重发（用户消息）：预填原文，确认后截断重发 */
async function onEditResend() {
  try {
    const { value } = await ElMessageBox.prompt(
      t("ai.editResendPlaceholder"),
      t("ai.editResend"),
      {
        inputValue: props.item.content,
        confirmButtonText: t("ai.editResend"),
        cancelButtonText: t("buttons.cancel")
      }
    );
    const text = String(value ?? "").trim();
    if (text && text !== props.item.content) emit("editResend", text);
  } catch {
    // 取消/关闭：不做变更
  }
}
</script>

<template>
  <div v-if="isSystem" class="flex flex-col items-center gap-1">
    <ChatSystemNotice :content="item.content" :error="item.extra?.error" />
    <el-button
      v-if="retryable"
      link
      type="primary"
      size="small"
      :disabled="retryDisabled"
      data-testid="ai-retry"
      @click="emit('retry')"
    >
      {{ t("ai.retry") }}
    </el-button>
  </div>
  <!-- 系统提示（流内失败降级等）：居中窄条 -->

  <!-- 用户消息：主色气泡（与聊天室一致）+ 悬停编辑重发 -->
  <div
    v-else-if="isUser"
    class="group mb-2 flex flex-col items-end"
    :class="{ 'list-item-enter': fresh }"
  >
    <ChatTextBubble :content="item.content" mine class="max-w-4/5" />
    <el-button
      link
      size="small"
      class="mt-1 opacity-0 group-hover:opacity-100"
      :disabled="managing || retryDisabled"
      data-testid="ai-edit-resend"
      @click="onEditResend"
    >
      {{ t("ai.editResend") }}
    </el-button>
  </div>

  <!-- AI 回复：头像 + 思考/正文/出处 + 内嵌卡片 -->
  <div v-else class="mb-2 flex gap-2" :class="{ 'list-item-enter': fresh }">
    <ChatMessageAvatar ai />
    <div class="flex min-w-0 max-w-4/5 flex-col">
      <div
        class="mb-1 flex flex-wrap items-center gap-2 text-xs text-(--el-text-color-secondary)"
      >
        <span>{{ t("chat.aiAssistant") }}</span>
        <span v-if="timeLabel">{{ timeLabel }}</span>
        <el-button
          v-if="item.content"
          link
          type="primary"
          size="small"
          data-testid="ai-copy"
          @click="copyAnswer"
        >
          {{ t("ai.copy") }}
        </el-button>
        <el-button
          v-if="runnable && !retryable"
          link
          type="primary"
          size="small"
          :disabled="retryDisabled || managing"
          data-testid="ai-regenerate"
          @click="emit('regenerate')"
        >
          {{ t("ai.regenerate") }}
        </el-button>
        <el-button
          link
          type="danger"
          size="small"
          :disabled="managing"
          data-testid="ai-delete-message"
          @click="emit('remove')"
        >
          {{ t("buttons.delete") }}
        </el-button>
        <!-- 回答反馈：点赞 / 点踩（再点取消） -->
        <el-button
          v-if="item.content"
          link
          size="small"
          :type="feedback === 'up' ? 'primary' : 'default'"
          :icon="useRenderIcon(ThumbUpIcon)"
          :disabled="managing"
          :title="t('ai.feedbackUp')"
          data-testid="ai-feedback-up"
          @click="toggleFeedback('up')"
        />
        <el-button
          v-if="item.content"
          link
          size="small"
          :type="feedback === 'down' ? 'danger' : 'default'"
          :icon="useRenderIcon(ThumbDownIcon)"
          :disabled="managing"
          :title="t('ai.feedbackDown')"
          data-testid="ai-feedback-down"
          @click="toggleFeedback('down')"
        />
      </div>
      <AiMessageBlock
        :reasoning="item.reasoning"
        :content="item.content"
        :sources="sources"
      />
      <AiNlCard
        v-if="nlResult"
        :result="nlResult"
        :runnable="runnable && nlRunnable"
        :running="nlRunning"
        @run="dsl => emit('runNl', dsl)"
      />
      <AiResultTable v-if="runResult" :data="runResult" />
      <MessageActionAttachments
        :extra="item.extra"
        :runnable="runnable"
        :executor="actionExecutor"
      />
      <div
        v-if="item.extra?.partial"
        class="mt-1 flex items-center gap-2 text-xs text-(--el-text-color-secondary)"
      >
        <span>{{ t("ai.partialHint") }}: {{ item.extra.partial }}</span>
        <el-button
          link
          type="primary"
          size="small"
          :disabled="retryDisabled"
          data-testid="ai-retry"
          @click="emit('retry')"
        >
          {{ t("ai.retry") }}
        </el-button>
      </div>
      <div
        v-else-if="hasExecutable && !runnable"
        class="mt-1 text-xs text-(--el-text-color-secondary)"
      >
        {{ t("ai.latestOnlyHint") }}
      </div>
    </div>
  </div>
</template>

<style scoped>
/* a11y：link 型 danger 按钮使用标准 danger 色在浅底上对比度不足（小字号需 ≥4.5:1），
   统一深一档，满足 WCAG AA。 */
:deep(.el-button--danger.is-link) {
  color: var(--el-color-danger-dark-2);
}
</style>
