<script lang="ts" setup>
import { computed, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { hasAuth } from "@/router/utils";
import { isSuccess } from "@/api/types";
import { aiProfileApi, listAiProfileRows } from "@/api/ai/ai";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

/**
 * 首次配置向导：没有任何档案时的「快速开始」卡。
 *
 * 完整档案表单有连接/采样/行为三组约 18 个字段，首次使用只需
 * 接口地址 / API Key / 模型三项即可启用对话问答——本卡一次提交完成
 * 「创建 chat 档案并激活」（后端 perform_create 支持 is_active=true 直接
 * 顶掉旧激活档案）。已有档案或没有创建权限时不渲染。
 */
defineOptions({ name: "AiQuickStartCard" });

const emit = defineEmits<{ created: [] }>();

const { t } = useI18n();

const canCreate = computed(() => hasAuth("create:AiProfile"));
const canList = computed(() => hasAuth("list:AiProfile"));
const loading = ref(true);
/** 没有任何档案（空库）时展示向导；null = 尚未确认 */
const empty = ref<boolean | null>(null);
const submitting = ref(false);

const form = reactive({
  name: "",
  base_url: "",
  api_key: "",
  model: ""
});

/**
 * 常见 OpenAI 兼容供应商预设：选一个自动填地址与模型，降低首次配置门槛
 * （api_key 与 Ollama 的容器网络放行仍需用户自行处理，卡面有提示）。
 * 品牌名按原文展示；「本机」这类说明性文字走词条，随界面语言切换。
 */
const providerPresets = computed(() => [
  {
    key: "deepseek",
    label: "DeepSeek",
    base_url: "https://api.deepseek.com/v1",
    model: "deepseek-chat"
  },
  {
    key: "openai",
    label: "OpenAI",
    base_url: "https://api.openai.com/v1",
    model: "gpt-4o-mini"
  },
  {
    key: "ollama",
    label: t("aiConfig.presetOllamaLocal"),
    base_url: "http://host.docker.internal:11434/v1",
    model: "qwen2.5:7b"
  }
]);

const provider = ref<string>("deepseek");

const applyPreset = (key: string) => {
  const preset = providerPresets.value.find(item => item.key === key);
  if (!preset) return;
  form.base_url = preset.base_url;
  form.model = preset.model;
};

applyPreset(provider.value);

const loadEmpty = async () => {
  if (!canList.value) return;
  loading.value = true;
  try {
    const res = await aiProfileApi.list({ page: 1, size: 1 }).catch(() => null);
    if (res && isSuccess(res)) {
      empty.value = listAiProfileRows(res).length === 0;
    }
  } finally {
    loading.value = false;
  }
};

onMounted(loadEmpty);

const submit = async () => {
  if (submitting.value) return;
  if (!form.base_url.trim() || !form.api_key.trim() || !form.model.trim()) {
    message(t("aiConfig.quickStartRequired"), { type: "warning" });
    return;
  }
  submitting.value = true;
  try {
    const res = await aiProfileApi
      .create({
        name: form.name.trim() || t("aiConfig.quickStartDefaultName"),
        purpose: "chat",
        base_url: form.base_url.trim(),
        api_key: form.api_key.trim(),
        model: form.model.trim(),
        is_active: true
      })
      .catch(normalizeError);
    if (!isSuccess(res)) {
      message(
        String(
          (res as { detail?: string }).detail || t("aiConfig.quickStartFailed")
        ),
        {
          type: "warning"
        }
      );
      return;
    }
    message(t("aiConfig.quickStartDone"), { type: "success" });
    form.api_key = "";
    empty.value = false;
    emit("created");
  } finally {
    submitting.value = false;
  }
};
</script>

<template>
  <el-card
    v-if="canCreate && empty"
    v-loading="loading"
    class="mb-3"
    shadow="never"
    data-testid="ai-quick-start"
  >
    <template #header>
      <div class="flex items-center gap-2">
        <span class="font-semibold">{{ t("aiConfig.quickStartTitle") }}</span>
        <el-tag size="small" type="warning" effect="plain">
          {{ t("aiConfig.quickStartBadge") }}
        </el-tag>
      </div>
    </template>
    <p class="mb-3 text-sm text-(--el-text-color-secondary)">
      {{ t("aiConfig.quickStartDesc") }}
    </p>
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <span class="text-sm">{{ t("aiConfig.quickStartProvider") }}</span>
      <el-radio-group
        v-model="provider"
        size="small"
        data-testid="ai-quick-provider"
        @change="value => applyPreset(String(value))"
      >
        <el-radio-button
          v-for="preset in providerPresets"
          :key="preset.key"
          :value="preset.key"
        >
          {{ preset.label }}
        </el-radio-button>
      </el-radio-group>
      <span
        v-if="provider === 'ollama'"
        class="text-xs text-(--el-text-color-secondary)"
      >
        {{ t("aiConfig.ollamaHint") }}
      </span>
    </div>
    <div class="grid grid-cols-1 gap-3 md:grid-cols-2">
      <el-input
        v-model="form.base_url"
        :placeholder="t('aiConfig.quickStartBaseUrlPlaceholder')"
        data-testid="ai-quick-base-url"
      >
        <template #prepend>{{ t("aiConfig.quickStartBaseUrl") }}</template>
      </el-input>
      <el-input
        v-model="form.model"
        :placeholder="t('aiConfig.quickStartModelPlaceholder')"
        data-testid="ai-quick-model"
      >
        <template #prepend>{{ t("aiConfig.quickStartModel") }}</template>
      </el-input>
      <el-input
        v-model="form.api_key"
        type="password"
        show-password
        :placeholder="t('aiConfig.apiKeyHint')"
        data-testid="ai-quick-api-key"
      >
        <template #prepend>{{ t("aiConfig.quickStartApiKey") }}</template>
      </el-input>
      <el-input
        v-model="form.name"
        :placeholder="t('aiConfig.quickStartDefaultName')"
        data-testid="ai-quick-name"
      >
        <template #prepend>{{ t("aiConfig.quickStartName") }}</template>
      </el-input>
    </div>
    <div class="mt-3 flex-bc gap-2">
      <span class="text-xs text-(--el-text-color-secondary)">
        {{ t("aiConfig.quickStartHint") }}
      </span>
      <el-button
        type="primary"
        :loading="submitting"
        data-testid="ai-quick-submit"
        @click="submit"
      >
        {{ t("aiConfig.quickStartAction") }}
      </el-button>
    </div>
  </el-card>
</template>
