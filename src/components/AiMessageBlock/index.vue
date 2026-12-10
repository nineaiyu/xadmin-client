<script lang="ts" setup>
import { h } from "vue";
import { useI18n } from "vue-i18n";

import AiMarkdown from "@/components/AiMarkdown";
import AiThinking from "@/components/AiThinking";
import { addDrawer } from "@/components/ReDrawer";
import { drawerSize } from "@/components/ReDialog/size";
import { aiAssistantApi, type AiSource } from "@/api/ai/ai";
import { isSuccess } from "@/api/types";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

import type { AiMessageBlockProps } from "./types";
/**
 * AI 回复统一块（聊天室 / AI 助手文档问答 共用的一套布局）。
 *
 * 结构：思考面板（有思考时）→ 正文（流式追加 + 光标 / 空态三点动画）→ 出处。
 * 外壳为浅色气泡（--el-fill-color-light），三处视觉与行为完全一致：
 * - 流式：思考增量实时上屏（AiThinking 自动展开），正文逐字追加；
 * - 等待首字：正文区显示"思考中…"三点动画（不再只靠文字占位）；
 * - 完成：正文定格，思考收进折叠条（可点击展开回看）；
 * - 出处可点击：按 path + chunk_index 回查块全文，抽屉展示原文溯源。
 *
 * 去重口径：思考面板自带"思考中…"标题，此时底部不再重复渲染等待动画
 * （两者同屏会看到两处"思考中"）；仅当模型不产思考（reasoning 为空）时，
 * 等待动画才作为唯一的活动指示出现。
 */
defineOptions({
  name: "AiMessageBlock"
});

const props = withDefaults(defineProps<AiMessageBlockProps>(), {
  reasoning: "",
  content: "",
  streaming: false,
  sources: () => []
});

const { t } = useI18n();

/** 思考面板在「思考中」或「有思考内容」时出现 */
const showThinking = () => Boolean(props.reasoning);

/** 出处点击溯源：回查知识块全文并以抽屉展示（块已删除/更新给出可读提示） */
async function openSource(source: AiSource) {
  // 历史出处可能只有标题（无 path）：不可溯源，渲染为纯文本且不触发回查
  if (!source.path) return;
  const res = await aiAssistantApi
    .source(source.path, source.chunk_index ?? 0)
    .catch(normalizeError);
  if (!isSuccess(res) || !res.data) {
    message(
      String((res as { detail?: string }).detail || t("ai.sourceLoadFailed")),
      { type: "warning" }
    );
    return;
  }
  const data = res.data as {
    title: string;
    path: string;
    chunk_index: number;
    content: string;
  };
  addDrawer({
    title: `${t("ai.sourceTitle")} · ${data.title || source.title}`,
    size: drawerSize("md"),
    hideFooter: true,
    contentRenderer: () =>
      h("div", { class: "flex h-full flex-col gap-2 p-1" }, [
        h(
          "div",
          { class: "text-xs text-(--el-text-color-secondary) break-all" },
          `${data.path} · ${t("ai.sourceChunk", { n: data.chunk_index + 1 })}`
        ),
        h(
          "pre",
          {
            class:
              "m-0 overflow-auto whitespace-pre-wrap rounded-lg bg-(--el-fill-color-light) p-3 text-sm leading-relaxed break-all"
          },
          data.content
        )
      ])
  });
}
</script>

<template>
  <div class="ai-message" data-testid="ai-message">
    <AiThinking
      v-if="showThinking()"
      :text="reasoning"
      :streaming="streaming && !content"
    />

    <div v-if="content" class="ai-message__text">
      <AiMarkdown :content="content" :streaming="streaming" />
    </div>
    <div v-else-if="streaming && !showThinking()" class="ai-message__pending">
      <span class="ai-message__dots" aria-hidden="true"><i /><i /><i /></span>
      <span>{{ t("ai.thinkingRunning") }}</span>
    </div>

    <div v-if="sources?.length" class="ai-message__sources">
      <div class="ai-message__sources-title">{{ t("ai.sources") }}</div>
      <template v-for="(source, index) in sources" :key="index">
        <button
          v-if="source.path"
          type="button"
          class="ai-message__source"
          :title="t('ai.sourceOpenTitle')"
          data-testid="ai-source-link"
          @click="openSource(source)"
        >
          [{{ index + 1 }}] {{ source.title }} ({{ source.path }})
        </button>
        <div
          v-else
          class="ai-message__source"
          data-testid="ai-source-title-only"
        >
          [{{ index + 1 }}] {{ source.title }}
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.ai-message {
  display: block;
  width: fit-content;
  max-width: 100%;
  padding: var(--space-2-5) var(--space-3);
  font-size: var(--el-font-size-base);
  line-height: var(--line-height-loose);
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: var(--radius-lg);
}

.ai-message__text {
  white-space: pre-wrap;
}

/* 等待首字：三点跳动 + 文案（替代纯文字占位） */
.ai-message__pending {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  color: var(--el-text-color-secondary);
}

.ai-message__dots {
  display: inline-flex;
  gap: var(--space-0-5);
  align-items: center;
  height: 1em;
}

.ai-message__dots i {
  width: 5px;
  height: 5px;
  background: var(--el-color-primary);
  border-radius: 50%;
  animation: ai-message-bounce 1.2s ease-in-out infinite;
}

.ai-message__dots i:nth-child(2) {
  animation-delay: 0.15s;
}

.ai-message__dots i:nth-child(3) {
  animation-delay: 0.3s;
}

.ai-message__sources {
  padding-top: var(--space-1-5);
  margin-top: var(--space-2);
  font-size: var(--el-font-size-extra-small);
  line-height: var(--line-height-relaxed);
  color: var(--el-text-color-secondary);
  border-top: 1px solid var(--el-border-color-lighter);
}

.ai-message__sources-title {
  margin-bottom: var(--space-0-5);
}

.ai-message__source {
  display: block;
  width: 100%;
  padding: 0;
  text-align: left;
  overflow-wrap: anywhere;
  background: none;
  border: 0;
}

button.ai-message__source {
  cursor: pointer;
}

button.ai-message__source:hover {
  color: var(--el-color-primary);
  text-decoration: underline;
}

@keyframes ai-message-bounce {
  0%,
  60%,
  100% {
    opacity: 0.4;
    transform: translateY(0);
  }

  30% {
    opacity: 1;
    transform: translateY(-3px);
  }
}
</style>
