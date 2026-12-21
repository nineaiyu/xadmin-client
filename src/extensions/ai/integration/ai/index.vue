<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { AiConsoleFeature } from "@/api/ai/ai";
import { useAiConsole } from "./hooks/useAiConsole";
import { useAiConsoleStatus } from "./utils/useAiConsoleStatus";
import { resolveAiConsoleReady } from "./utils/aiConsoleState";
import { useAiConsolePermissions } from "./utils/useAiConsolePermissions";
import { useAiFeatureNav } from "./utils/useAiFeatureNav";
import { useAiConsoleTexts } from "./utils/useAiConsoleTexts";
import { useAiToolsCatalog } from "./utils/useAiToolsCatalog";
import { useAiConversationActions } from "./utils/useAiConversationActions";
import { useAiAskQuery } from "./utils/useAiAskQuery";
import { useFullHeightPanel } from "@/hooks/useFullHeightPanel";
import { ReNavDrawer } from "@/components/ReNavDrawer";
import ReResult from "@/components/ReResult";
import ReEmpty from "@/components/ReEmpty";
import AiFeatureNav from "./components/AiFeatureNav.vue";
import AiChatPanel from "./components/AiChatPanel.vue";

/**
 * AI 助手控制台：微信式左右分栏（与聊天室同一套布局口径）。
 *
 * 左栏 = 功能导航（文档问答 / 数据查询 / 指令执行，按权限点组装）；
 * 右栏 = 该入口的持久化消息流 + 输入区（AiChatPanel）。
 * 三个入口各自独立的持久化消息流（服务端 AiChatMessage），切换入口
 * 即切换消息流；窄屏（<768px）左栏折叠为抽屉。
 *
 * 路由/keep-alive 依赖组件名 `AiAssistant`。
 */
defineOptions({
  name: "AiAssistant"
});

const { t } = useI18n();
const aiConsole = useAiConsole();

const {
  canAsk,
  canInterpret,
  canRun,
  canExecute,
  canUseConsole,
  canOpenConfig
} = useAiConsolePermissions();

const { status, tools, statusFailed, toolsFailed, loadStatus } =
  useAiConsoleStatus({ canExecute: () => canExecute.value });

// 只授 ask:AiAssistant 等单入口权限时不再把整页判死：页顶给出降级说明
const ready = computed(() =>
  resolveAiConsoleReady(status.value, canUseConsole.value)
);

const { entries, activeEntry } = useAiFeatureNav({
  feature: aiConsole.feature,
  canAsk,
  canInterpret,
  canExecute
});

const { placeholder, emptyText, examples, subtitle, navFooter } =
  useAiConsoleTexts({
    feature: aiConsole.feature,
    ready,
    status,
    tools,
    activeEntry
  });

const { showToolCatalog, openToolCatalog } = useAiToolsCatalog({
  feature: aiConsole.feature,
  tools
});

const { onNewConversation, onRenameConversation, onRemoveConversation } =
  useAiConversationActions({
    newConversation: aiConsole.newConversation,
    renameConversation: aiConsole.renameConversation,
    deleteConversation: aiConsole.deleteConversation
  });

const { askPayload } = useAiAskQuery({
  feature: aiConsole.feature,
  canAsk,
  loadStatus
});

const drawerVisible = ref(false);
/** 控制台面板高度与窄屏折叠：与聊天室同一布局口径（视口实测），
 *  替代 calc(100vh - 164px) 魔数 */
const { pageRef, panelHeight, panelMinHeight, isNarrow } = useFullHeightPanel();

function selectFeature(key: AiConsoleFeature) {
  aiConsole.feature.value = key;
  if (isNarrow.value) drawerVisible.value = false;
}
</script>

<template>
  <div ref="pageRef">
    <!-- 控制台面板满宽铺开（不再 pr-[1%]：与聊天室口径一致，四边只保留
         main-content 的 24px 统一边距）；高度按视口实测（useFullHeightPanel） -->
    <template v-if="statusFailed && !canUseConsole">
      <el-card shadow="never" data-testid="ai-status-state">
        <ReResult status="error" :title="t('ai.statusLoadFailed')">
          <template #extra>
            <el-button type="primary" @click="loadStatus">
              {{ t("ai.retry") }}
            </el-button>
          </template>
        </ReResult>
      </el-card>
    </template>
    <template v-else-if="status && !status.enabled">
      <el-card shadow="never" data-testid="ai-status-state">
        <ReResult status="warning" :title="t('ai.disabledHint')">
          <template #extra>
            <router-link v-if="canOpenConfig" to="/integration/ai/config">
              <el-button type="primary">{{ t("ai.goConfig") }}</el-button>
            </router-link>
            <span v-else class="text-(--el-text-color-secondary)">
              {{ t("ai.contactAdmin") }}
            </span>
          </template>
        </ReResult>
      </el-card>
    </template>
    <template v-else-if="status && !status.configured">
      <el-card shadow="never" data-testid="ai-status-state">
        <ReResult status="info" :title="t('ai.notConfiguredHint')">
          <template #extra>
            <router-link v-if="canOpenConfig" to="/integration/ai/config">
              <el-button type="primary">{{ t("ai.goConfig") }}</el-button>
            </router-link>
            <span v-else class="text-(--el-text-color-secondary)">
              {{ t("ai.contactAdmin") }}
            </span>
          </template>
        </ReResult>
      </el-card>
    </template>
    <template v-else-if="status || canUseConsole">
      <el-alert
        v-if="statusFailed"
        class="mb-2"
        type="warning"
        :closable="false"
        show-icon
        :title="t('ai.statusDegraded')"
      />
      <el-alert
        v-if="toolsFailed && canExecute"
        class="mb-2"
        type="warning"
        :closable="false"
        show-icon
        :title="t('ai.toolsLoadFailed')"
      >
        <el-button link type="primary" size="small" @click="loadStatus">
          {{ t("ai.retry") }}
        </el-button>
      </el-alert>
      <div
        class="ai-console flex overflow-hidden"
        :style="{
          height: `${panelHeight}px`,
          minHeight: `${panelMinHeight}px`
        }"
        data-testid="ai-console"
      >
        <AiFeatureNav
          v-if="!isNarrow"
          class="w-70 shrink-0"
          :entries="entries"
          :active="aiConsole.feature.value"
          :conversations="aiConsole.conversations.value"
          :active-conversation-id="aiConsole.currentConversationId.value"
          :footer="navFooter"
          @select="selectFeature"
          @new-conversation="onNewConversation"
          @select-conversation="aiConsole.selectConversation"
          @rename="onRenameConversation"
          @remove="onRemoveConversation"
        />

        <ReNavDrawer v-model="drawerVisible" :narrow="isNarrow">
          <AiFeatureNav
            :entries="entries"
            :active="aiConsole.feature.value"
            :conversations="aiConsole.conversations.value"
            :active-conversation-id="aiConsole.currentConversationId.value"
            :footer="navFooter"
            @select="selectFeature"
            @new-conversation="onNewConversation"
            @select-conversation="aiConsole.selectConversation"
            @rename="onRenameConversation"
            @remove="onRemoveConversation"
          />
        </ReNavDrawer>

        <AiChatPanel
          class="grow"
          :title="activeEntry?.title ?? ''"
          :subtitle="subtitle"
          :placeholder="placeholder"
          :empty-text="emptyText"
          :disabled="!ready || !activeEntry"
          :initial-draft="askPayload"
          :failed-draft="aiConsole.failedDraft.value"
          :loading-history="aiConsole.loadingHistory.value"
          :has-more="aiConsole.hasMore.value"
          :loading-more="aiConsole.loadingMore.value"
          :groups="aiConsole.messageGroups.value"
          :active-streaming="aiConsole.activeStreaming.value"
          :streaming="Boolean(aiConsole.activeStreaming.value)"
          :pending-count="aiConsole.pendingCount.value"
          :nl-running="aiConsole.nlRunning.value"
          :nl-runnable="canRun"
          :action-executor="aiConsole.executeAction"
          :is-narrow="isNarrow"
          :managing="aiConsole.managing.value"
          @send="aiConsole.send"
          @stop="aiConsole.abortStream"
          @load-more="aiConsole.loadMore"
          @scroll="aiConsole.onScroll"
          @scroll-to-bottom="aiConsole.scrollToBottom"
          @scroller="el => (aiConsole.scroller.value = el)"
          @toggle-nav="drawerVisible = true"
          @run-nl="dsl => aiConsole.runNl(dsl)"
          @retry="text => aiConsole.send(text)"
          @delete-message="id => aiConsole.deleteMessage(id)"
          @regenerate="id => aiConsole.regenerate(id)"
          @edit-resend="(id, text) => aiConsole.editResend(id, text)"
          @feedback="(id, value) => aiConsole.setFeedback(id, value)"
        >
          <template #actions>
            <!-- 工具目录：与聊天室的头部动作同口径（面板右上角，link 轻量按钮），
                 只在「指令执行」入口出现 -->
            <el-button
              v-if="showToolCatalog"
              link
              size="small"
              data-testid="ai-tool-catalog-trigger"
              @click="openToolCatalog"
            >
              {{ t("ai.toolCatalog", { count: tools?.tools.length ?? 0 }) }}
            </el-button>
            <!-- 宽屏新对话入口在左栏导航；窄屏（左栏折叠）在右栏头部补一个 -->
            <el-button
              v-if="ready && activeEntry && isNarrow"
              size="small"
              plain
              :disabled="Boolean(aiConsole.activeStreaming.value)"
              data-testid="ai-new-conversation"
              @click="onNewConversation"
            >
              {{ t("ai.newConversation") }}
            </el-button>
          </template>
          <!-- 空态：文案 + 示例问题（点击即发送），替代不知道能问什么的空白首屏 -->
          <template #empty>
            <div class="flex flex-col items-center gap-3 py-6">
              <ReEmpty :description="emptyText" />
              <div class="flex max-w-2xl flex-wrap justify-center gap-2">
                <el-button
                  v-for="(example, index) in examples"
                  :key="index"
                  size="small"
                  plain
                  :disabled="!ready"
                  data-testid="ai-example-question"
                  @click="aiConsole.send(example)"
                >
                  {{ example }}
                </el-button>
              </div>
            </div>
          </template>
        </AiChatPanel>
      </div>
    </template>
  </div>
</template>

<style lang="scss" scoped>
/* 控制台面板：与卡片同一视觉语言（圆角 + 浅阴影 + 主题边框），此前仅 1px 边线 */
.ai-console {
  /* a11y：控制台内大量小号说明文字，secondary 档在浅色表面仅约 3.5:1；
     收口到 regular 档（≥4.5:1），局部覆盖不影响其它页面 */
  --el-text-color-secondary: var(--el-text-color-regular);

  background: var(--el-bg-color-overlay);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--radius-xl);
  box-shadow: var(--el-box-shadow-light);
}
</style>
