<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  aiAssistantApi,
  aiConfigApi,
  aiProfileApi,
  listAiProfileRows,
  type AiProfileItem
} from "@/api/ai/ai";
import { capabilityTagItems } from "../utils/capabilities";
import { purposeLabelKey } from "../utils/purpose";

/**
 * 当前生效链路头条：档案表格上方的「全局状态卡」。
 *
 * 左侧全局开关总览（助手 / NL 查数 / 动作草稿 三枚状态章），右侧按用途
 * 展示正在生效的档案（对话 / 结构化 / 向量化各一：未配置显兜底语义）。
 * 数据 = Setting 回落配置 + 档案列表激活项，与页内数据同源，无额外端点。
 *
 * 主开关标签区分「已开启但未配置模型」：AI 实际可用性 = 开关 && is_configured
 * （status 接口 configured 字段），否则助手页显示「未启用」而本页显示「使用中」，
 * 两处口径矛盾。
 */
defineOptions({
  name: "AiActiveProfilesBar"
});

const { t } = useI18n();

const loading = ref(false);
/** 全局开关数据状态：未拿到响应前不渲染「已启用」，避免 403/失败被伪装成 true */
const settingsState = ref<"loading" | "ready" | "error">("loading");
const assistantEnabled = ref(true);
/** 是否已完成模型配置（status.configured）；null = 无法确认（无权限/接口失败） */
const configured = ref<boolean | null>(null);
const featureFlags = ref({
  nlQuery: true,
  action: true,
  nativeTools: true
});
const profiles = ref<AiProfileItem[]>([]);

const load = async () => {
  loading.value = true;
  try {
    // 全局开关 / 档案列表 / 可用性状态并行拉取（三者独立渲染）
    const [settingsRes, profilesRes, statusRes] = await Promise.all([
      aiConfigApi.retrieve().catch(() => null),
      aiProfileApi.list({ page: 1, size: 100 }).catch(() => null),
      aiAssistantApi.status().catch(() => null)
    ]);
    if (settingsRes && isSuccess(settingsRes)) {
      settingsState.value = "ready";
      const data = settingsRes.data as Record<string, unknown>;
      assistantEnabled.value = Boolean(data?.AI_ASSISTANT_ENABLED ?? true);
      featureFlags.value = {
        nlQuery: Boolean(data?.AI_NL_QUERY_ENABLED ?? true),
        action: Boolean(data?.AI_ACTION_ENABLED ?? true),
        nativeTools: Boolean(data?.AI_NATIVE_TOOLS_ENABLED ?? true)
      };
    } else {
      settingsState.value = "error";
    }
    if (statusRes && isSuccess(statusRes)) {
      configured.value = Boolean(
        (statusRes.data as { configured?: boolean } | null)?.configured
      );
    }
    if (profilesRes && isSuccess(profilesRes)) {
      profiles.value = listAiProfileRows<AiProfileItem>(profilesRes);
    }
  } finally {
    loading.value = false;
  }
};

onMounted(load);

/** 供父级在档案创建/变更后联动刷新（快速开始卡创建成功即时更新状态条） */
defineExpose({ reload: load });

/** 主开关标签（三态）：关闭 → 已停用；开启且未配置 → 未配置模型；开启且已配置 → 使用中 */
const assistantTag = computed(() => {
  if (!assistantEnabled.value) {
    return { type: "info" as const, text: t("aiConfig.profileOff") };
  }
  if (configured.value === false) {
    return {
      type: "warning" as const,
      text: t("aiConfig.assistantOnNotConfigured")
    };
  }
  return { type: "success" as const, text: t("aiConfig.profileOn") };
});

const featureChips = computed(() => [
  {
    key: "nlQuery",
    label: t("aiConfig.nlQueryEnabled"),
    on: featureFlags.value.nlQuery
  },
  {
    key: "action",
    label: t("aiConfig.actionEnabled"),
    on: featureFlags.value.action
  },
  {
    key: "nativeTools",
    label: t("aiConfig.nativeTools"),
    on: featureFlags.value.nativeTools
  }
]);

/** 按用途取激活档案；向量化用途缺席时提示需单独配置（不做回落） */
const activePurposes = computed(() => {
  const byPurpose = (purpose: string) =>
    profiles.value.find(
      row => row.is_active && (row.purpose ?? "chat") === purpose
    ) ?? null;
  return [
    { purpose: "chat", row: byPurpose("chat") },
    { purpose: "structured", row: byPurpose("structured") },
    { purpose: "embedding", row: byPurpose("embedding") }
  ];
});
</script>

<template>
  <div
    v-loading="loading"
    class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2"
  >
    <!-- 全局总开关：只有拿到真实配置才渲染启用/停用，403/失败显示未知 -->
    <template v-if="settingsState === 'ready'">
      <el-tag
        size="small"
        :type="assistantTag.type"
        effect="light"
        data-testid="ai-assistant-state"
      >
        {{ t("aiConfig.assistantEnabled") }}：{{ assistantTag.text }}
      </el-tag>
      <!-- 功能开关 -->
      <el-tag
        v-for="chip in featureChips"
        :key="chip.key"
        :type="chip.on ? 'success' : 'info'"
        effect="plain"
        size="small"
      >
        {{ chip.label }}：{{
          chip.on ? t("aiConfig.profileOn") : t("aiConfig.profileOff")
        }}
      </el-tag>
    </template>
    <el-alert
      v-else-if="settingsState === 'error'"
      class="w-full"
      type="warning"
      :closable="false"
      show-icon
      :title="t('aiConfig.statusUnknown')"
    >
      <template #default>
        <span class="text-sm">{{ t("aiConfig.statusUnknownHint") }}</span>
        <el-button link type="primary" size="small" @click="load">
          {{ t("aiConfig.retry") }}
        </el-button>
      </template>
    </el-alert>
    <span class="text-(--el-text-color-secondary) text-sm">
      {{ t("aiConfig.activeProfilesTitle") }}
    </span>
    <!-- 按用途展示生效档案 -->
    <template v-for="item in activePurposes" :key="item.purpose">
      <template v-if="item.row">
        <el-tag type="info" effect="dark" size="small">
          {{ t(purposeLabelKey(item.purpose)) }}
        </el-tag>
        <span class="text-sm font-medium">{{ item.row.name }}</span>
        <el-tag
          v-for="cap in capabilityTagItems(
            (item.row.capabilities ?? {}) as Record<
              string,
              { ok?: boolean } | undefined
            >,
            t
          )"
          :key="cap.key"
          :type="cap.type"
          size="small"
          effect="plain"
        >
          {{ cap.label }}
        </el-tag>
      </template>
      <el-tag
        v-else-if="item.purpose === 'embedding'"
        type="warning"
        size="small"
        effect="plain"
      >
        {{ t(purposeLabelKey(item.purpose)) }}：{{
          t("aiConfig.purposeEmbeddingHint")
        }}
      </el-tag>
    </template>
  </div>
</template>
