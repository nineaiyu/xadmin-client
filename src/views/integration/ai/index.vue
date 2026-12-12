<script lang="ts" setup>
import { computed, h, onActivated, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { message } from "@/utils/message";
import { isSuccess } from "@/api/types";
import {
  aiAssistantApi,
  type AiConsoleFeature,
  type AiStatus,
  type AiToolsResult
} from "@/api/ai/ai";
import { useAiConsole } from "./hooks/useAiConsole";
import { resolveAiConsoleReady } from "./utils/aiConsoleState";
import { useFullHeightPanel } from "@/hooks/useFullHeightPanel";
import { addDrawer } from "@/components/ReDrawer";
import { drawerSize } from "@/components/ReDialog/size";
import { ReNavDrawer } from "@/components/ReNavDrawer";
import ReResult from "@/components/ReResult";
import ReEmpty from "@/components/ReEmpty";
import AiFeatureNav, {
  type AiFeatureEntry
} from "./components/AiFeatureNav.vue";
import AiChatPanel from "./components/AiChatPanel.vue";
import ToolCatalogDrawer from "./components/ToolCatalogDrawer.vue";
import DocIcon from "~icons/ep/document";
import DataIcon from "~icons/ep/data-analysis";
import ActionIcon from "~icons/ri/terminal-window-line";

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

// 权限点响应式求值：权限表是异步就绪的 store 状态，setup 期一次性快照会失真
const canAsk = computed(() => hasAuth("ask:AiAssistant"));
const canInterpret = computed(() => hasAuth("interpret:AiAssistant"));
const canRun = computed(() => hasAuth("run:AiAssistant"));
const canExecute = computed(() => hasAuth("actionExecute:AiAssistant"));
const canUseConsole = computed(
  () => canAsk.value || canInterpret.value || canExecute.value
);
/** 配置页有独立权限面：无权限的账号不渲染跳转（否则落到 404），降级提示联系管理员 */
const canOpenConfig = computed(() => hasAuth("list:AiAssistantConfig"));

const status = ref<AiStatus | null>(null);
const tools = ref<AiToolsResult | null>(null);
/** 工具清单加载失败（无缓存值时）：显式提示 + 重试入口，避免入口静默消失 */
const toolsFailed = ref(false);
/** 状态拉取失败（尚无可渲染的状态时）显示显式错误态而非整页空白 */
const statusFailed = ref(false);

/** 工具目录（只读）：命令式抽屉，内容组件只接收工具清单 */
const openToolCatalog = () => {
  addDrawer({
    title: t("ai.toolCatalogTitle"),
    size: drawerSize("sm"),
    hideFooter: true,
    contentRenderer: () =>
      h(ToolCatalogDrawer, { tools: tools.value?.tools ?? [] })
  });
};

/** 工具目录入口只在「指令执行」入口出现：问答 / 数据查询不消费工具清单 */
const showToolCatalog = computed(
  () =>
    aiConsole.feature.value === "action" && Boolean(tools.value?.tools.length)
);

const loadStatus = async () => {
  toolsFailed.value = false;
  // 状态与工具清单并行拉取（两者独立渲染，串行只是历史写法的两段 RTT）
  const [res, toolRes] = await Promise.all([
    aiAssistantApi.status().catch(() => null),
    // 工具清单只服务「指令执行」入口；只授 ask 的角色不需要它，
    // 避免其 403 再叠加一条误导性的「工具加载失败」提示
    canExecute.value
      ? aiAssistantApi.tools().catch(() => null)
      : Promise.resolve(null)
  ]);
  if (res && isSuccess(res)) {
    status.value = res.data as AiStatus;
    statusFailed.value = false;
  } else {
    // 重新进入页面（keep-alive）时的失败保留已渲染的控制台，只有无任何状态时才显错误态
    if (!status.value) statusFailed.value = true;
  }
  if (canExecute.value) {
    if (toolRes && isSuccess(toolRes)) {
      tools.value = toolRes.data as AiToolsResult;
      toolsFailed.value = false;
    } else if (!tools.value) {
      // 工具清单失败且无缓存值：显式提示（此前静默，工具数恒显示 0 无从判断）
      toolsFailed.value = true;
      message(t("ai.toolsLoadFailed"), { type: "warning" });
    }
  }
};

const ready = computed(() =>
  // 状态接口不可用（如只授 ask:AiAssistant）时不再把整页判死：
  // 问答入口本身不依赖 status，允许直接使用，页面顶部给出降级说明
  resolveAiConsoleReady(status.value, canUseConsole.value)
);

/** 左栏入口按权限点组装（无权限的入口不出现） */
const entries = computed<AiFeatureEntry[]>(() => {
  const list: AiFeatureEntry[] = [];
  if (canAsk.value) {
    list.push({
      key: "docs",
      title: t("ai.featureDocs"),
      description: t("ai.featureDocsDesc"),
      icon: DocIcon
    });
  }
  if (canInterpret.value) {
    list.push({
      key: "nl",
      title: t("ai.featureNl"),
      description: t("ai.featureNlDesc"),
      icon: DataIcon
    });
  }
  if (canExecute.value) {
    list.push({
      key: "action",
      title: t("ai.featureAction"),
      description: t("ai.featureActionDesc"),
      icon: ActionIcon
    });
  }
  return list;
});

const activeEntry = computed(
  () =>
    entries.value.find(item => item.key === aiConsole.feature.value) ??
    entries.value[0] ??
    null
);

// 权限变化时当前入口可能不可见：回落第一个可用入口
watch(entries, list => {
  if (list.length && !list.some(item => item.key === aiConsole.feature.value)) {
    aiConsole.feature.value = list[0].key;
  }
});

const placeholder = computed(() => {
  if (aiConsole.feature.value === "nl") return t("ai.nlPlaceholder");
  if (aiConsole.feature.value === "action") return t("ai.actionPlaceholder");
  return t("ai.askPlaceholder");
});

const emptyText = computed(() => {
  const name = activeEntry.value?.title ?? t("ai.featureDocs");
  if (aiConsole.feature.value === "nl") {
    // 数据查询依赖「对当前账号可见的数据集」：空态直接给出前置条件，避免首问即失败
    return `${t("ai.emptyMessages", { name })} ${t("ai.nlDatasetHint")}`;
  }
  return t("ai.emptyMessages", { name });
});

/** 空态示例问题（按入口）：点击即发送，替代「不知道能问什么」的空白首屏 */
const examples = computed(() => {
  const prefix =
    aiConsole.feature.value === "nl"
      ? "exampleNl"
      : aiConsole.feature.value === "action"
        ? "exampleAction"
        : "exampleDocs";
  return [1, 2, 3].map(index => t(`ai.${prefix}${index}`));
});

const subtitle = computed(() => {
  if (!activeEntry.value) return "";
  if (aiConsole.feature.value === "docs" && status.value) {
    return `${t("ai.knowledgeChunks")}: ${status.value.chunks}`;
  }
  if (aiConsole.feature.value === "action" && tools.value) {
    return t("ai.actionToolCount", { count: tools.value.tools.length });
  }
  return activeEntry.value.description;
});

const navFooter = computed(() => (ready.value ? t("ai.persistHint") : ""));

const drawerVisible = ref(false);
/** 控制台面板高度与窄屏折叠：与聊天室同一布局口径（视口实测），
 *  替代 calc(100vh - 164px) 魔数 */
const { pageRef, panelHeight, panelMinHeight, isNarrow } = useFullHeightPanel();

function selectFeature(key: AiConsoleFeature) {
  aiConsole.feature.value = key;
  if (isNarrow.value) drawerVisible.value = false;
}

/** 「新对话」：新建并选中会话（不破坏历史，多话题各自独立上下文） */
async function onNewConversation() {
  const ok = await aiConsole.newConversation();
  if (ok) message(t("ai.newConversationDone"), { type: "success" });
}

/** 会话操作结果提示（重命名/删除由导航组件收集意图） */
async function onRenameConversation(id: string, title: string) {
  const ok = await aiConsole.renameConversation(id, title);
  if (ok) message(t("ai.renameDone"), { type: "success" });
}

async function onRemoveConversation(id: string) {
  const ok = await aiConsole.deleteConversation(id);
  if (ok) message(t("ai.deleteConversationDone"), { type: "success" });
}

const route = useRoute();
const router = useRouter();
/** 命令面板「问 AI」预填载荷（经 ?q= 携带）：seq 保证同词两次进入也触发预填 */
const askPayload = ref<{ seq: number; text: string } | null>(null);
let askSeq = 0;

/** 消费 ?q=：切到问答入口并预填输入框（消费后从 URL 移除，避免刷新重复预填） */
function consumeAskQuery() {
  const question =
    typeof route.query.q === "string" ? route.query.q.trim() : "";
  if (!question || !canAsk.value) return;
  aiConsole.feature.value = "docs";
  askPayload.value = { seq: ++askSeq, text: question };
  router.replace({ query: { ...route.query, q: undefined } });
}

let activatedOnce = false;
onMounted(() => {
  loadStatus();
  consumeAskQuery();
  activatedOnce = true;
});

// keep-alive 二次进入重新拉取状态；首次挂载已由 onMounted 拉取，避免双请求
onActivated(() => {
  if (!activatedOnce) {
    activatedOnce = true;
    return;
  }
  loadStatus();
  consumeAskQuery();
});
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
