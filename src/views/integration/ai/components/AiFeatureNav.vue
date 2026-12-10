<script lang="ts" setup>
import type { Component } from "vue";
import { useI18n } from "vue-i18n";
import { ElMessageBox } from "element-plus";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import ReEmpty from "@/components/ReEmpty";
import ReScrollbar from "@/components/ReScrollbar";
import type { AiConsoleFeature, AiConversationItem } from "@/api/ai/ai";

/**
 * 左栏：功能入口（文档问答 / 数据查询 / 指令执行）+ 当前入口的最近会话。
 *
 * 与聊天室 ChatSidebar 同一套视觉口径（列表项 + 头像 + 激活高亮）；入口的
 * 可见性由页面按权限点组装（entries），会话切换/重命名/删除由页面执行并
 * 回传结果（本组件只收集意图与做确认交互）。
 */
export type AiFeatureEntry = {
  key: AiConsoleFeature;
  title: string;
  description: string;
  icon: Component;
};

defineProps<{
  entries: AiFeatureEntry[];
  active: AiConsoleFeature;
  /** 当前入口的会话列表（活跃倒序） */
  conversations: AiConversationItem[];
  activeConversationId: string;
  /** 右栏头部副标题用的入口计数（如可用动作数），可选展示 */
  footer?: string;
}>();

const emit = defineEmits<{
  select: [AiConsoleFeature];
  newConversation: [];
  selectConversation: [string];
  rename: [string, string];
  remove: [string];
}>();

const { t } = useI18n();

/** 会话重命名（默认展示名进入输入框，空串恢复默认标题） */
async function onRename(conversation: AiConversationItem) {
  try {
    const { value } = await ElMessageBox.prompt(
      t("ai.renamePlaceholder"),
      t("ai.renameConversation"),
      {
        inputValue: conversation.title,
        confirmButtonText: t("ai.renameConversation"),
        cancelButtonText: t("buttons.cancel")
      }
    );
    emit("rename", conversation.id, String(value ?? "").trim());
  } catch {
    // 取消/关闭：不做变更
  }
}

async function onRemove(conversation: AiConversationItem) {
  try {
    await ElMessageBox.confirm(
      t("ai.deleteConversationConfirm"),
      t("ai.deleteConversation"),
      {
        type: "warning",
        confirmButtonText: t("ai.deleteConversation"),
        cancelButtonText: t("buttons.cancel")
      }
    );
    emit("remove", conversation.id);
  } catch {
    // 取消/关闭：保留下会话
  }
}
</script>

<template>
  <div
    class="flex h-full flex-col border-0 border-r border-solid border-(--divider)"
  >
    <div class="flex-bc gap-2 p-3">
      <span class="font-semibold">{{ t("ai.title") }}</span>
      <el-button
        size="small"
        plain
        :icon="useRenderIcon('ep/plus')"
        data-testid="ai-nav-new-conversation"
        @click="emit('newConversation')"
      >
        {{ t("ai.newConversation") }}
      </el-button>
    </div>

    <ReScrollbar class="grow" :label="t('ai.features')">
      <div class="pb-4">
        <div class="px-3 py-1">
          <span class="text-xs text-(--el-text-color-secondary)">
            {{ t("ai.features") }}
          </span>
        </div>
        <div
          v-for="entry in entries"
          :key="entry.key"
          class="sidebar-item mx-2 mb-1 cursor-pointer rounded p-2"
          :class="{ 'is-active': entry.key === active }"
          :data-testid="`ai-feature-${entry.key}`"
          @click="emit('select', entry.key)"
        >
          <div class="flex items-center gap-2">
            <el-avatar
              class="avatar-md shrink-0"
              :class="
                entry.key === active
                  ? 'bg-(--el-color-primary)'
                  : 'bg-(--el-color-info-light-3)'
              "
            >
              <el-icon>
                <component :is="useRenderIcon(entry.icon)" />
              </el-icon>
            </el-avatar>
            <div class="min-w-0 grow">
              <div class="truncate text-sm">{{ entry.title }}</div>
              <div class="truncate text-xs text-(--el-text-color-secondary)">
                {{ entry.description }}
              </div>
            </div>
          </div>
        </div>

        <div class="mt-2 px-3 py-1">
          <span class="text-xs text-(--el-text-color-secondary)">
            {{ t("ai.recentConversations") }}
          </span>
        </div>
        <div
          v-for="conversation in conversations"
          :key="conversation.id"
          class="sidebar-item group mx-2 mb-1 flex cursor-pointer items-center gap-1 rounded px-2 py-1.5"
          :class="{ 'is-active': conversation.id === activeConversationId }"
          :data-testid="`ai-conversation-${conversation.id}`"
          @click="emit('selectConversation', conversation.id)"
        >
          <span class="min-w-0 grow truncate text-sm">
            {{ conversation.title || t("ai.newConversation") }}
          </span>
          <el-button
            link
            size="small"
            class="opacity-100 md:opacity-0 md:group-hover:opacity-100"
            :icon="useRenderIcon('ep/edit-pen')"
            :title="t('ai.renameConversation')"
            :data-testid="`ai-conversation-rename-${conversation.id}`"
            @click.stop="onRename(conversation)"
          />
          <el-button
            link
            size="small"
            class="opacity-100 md:opacity-0 md:group-hover:opacity-100"
            :icon="useRenderIcon('ep/delete')"
            :title="t('ai.deleteConversation')"
            :data-testid="`ai-conversation-delete-${conversation.id}`"
            @click.stop="onRemove(conversation)"
          />
        </div>
        <ReEmpty
          v-if="!entries.length ? false : !conversations.length"
          :description="t('ai.noConversations')"
          size="small"
        />
      </div>
    </ReScrollbar>

    <div
      v-if="footer"
      class="border-0 border-t border-solid border-(--divider) px-3 py-2 text-xs text-(--el-text-color-secondary)"
    >
      {{ footer }}
    </div>
  </div>
</template>
