<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  knowledgeApi,
  type KnowledgeVectorStatus
} from "@/extensions/ai/api/ai/knowledge";

/**
 * 知识库向量状态条：常驻展示向量通道是否启用、模型、已构建与陈旧块数。
 *
 * 未配置 embedding 档案时显示「词频检索」降级说明（与检索链路行为一致）；
 * 接口失败（如无 retrieve 权限）静默隐藏，不阻塞页面主任务。
 */
defineOptions({ name: "KnowledgeVectorBar" });

const { t } = useI18n();

const status = ref<KnowledgeVectorStatus | null>(null);
const failed = ref(false);

onMounted(async () => {
  const res = await knowledgeApi.vectorStatus().catch(() => null);
  if (res && isSuccess(res) && res.data) {
    status.value = res.data as KnowledgeVectorStatus;
  } else {
    failed.value = true;
  }
});

const summary = computed(() => {
  if (!status.value?.enabled) return "";
  return t("aiKnowledge.vectorStats", {
    model: status.value.model || "-",
    embedded: status.value.embedded,
    stale: status.value.stale
  });
});
</script>

<template>
  <el-alert
    v-if="status"
    class="mb-2"
    :type="status.enabled ? 'success' : 'info'"
    :closable="false"
    show-icon
    data-testid="knowledge-vector-bar"
  >
    <template #title>
      {{
        status.enabled
          ? t("aiKnowledge.vectorEnabled")
          : t("aiKnowledge.vectorDisabled")
      }}
    </template>
    <span v-if="summary" class="text-xs">{{ summary }}</span>
  </el-alert>
</template>
