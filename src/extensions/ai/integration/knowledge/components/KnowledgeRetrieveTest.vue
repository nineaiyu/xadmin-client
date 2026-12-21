<script lang="ts" setup>
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { knowledgeApi } from "@/extensions/ai/api/ai/knowledge";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

/**
 * 知识库检索测试台：按问题跑一次真实检索（与问答链路同源：词频 + 可用时的
 * 向量混合、查询侧停用词过滤），管理员据此验证 RAG 命中效果与文档覆盖度。
 * 结果按分数降序，preview 为块内容摘要（与详情抽屉同口径）。
 */
defineOptions({ name: "KnowledgeRetrieveTest" });

type Hit = {
  title: string;
  path: string;
  chunk_index: number;
  score: number;
  preview: string;
};

const { t } = useI18n();

const question = ref("");
const loading = ref(false);
const searched = ref(false);
const results = ref<Hit[]>([]);

const run = async () => {
  const text = question.value.trim();
  if (!text || loading.value) return;
  loading.value = true;
  try {
    const res = await knowledgeApi.testRetrieve(text).catch(normalizeError);
    if (!isSuccess(res)) {
      message(
        String((res as { detail?: string }).detail || t("results.failed")),
        { type: "warning" }
      );
      return;
    }
    results.value = (res.data?.results ?? []) as Hit[];
    searched.value = true;
  } finally {
    loading.value = false;
  }
};
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="knowledge-retrieve-test">
    <div class="flex items-center gap-2">
      <el-input
        v-model="question"
        :placeholder="t('aiKnowledge.retrieveTestPlaceholder')"
        clearable
        data-testid="knowledge-retrieve-question"
        @keydown.enter="run"
      />
      <el-button
        type="primary"
        :loading="loading"
        data-testid="knowledge-retrieve-run"
        @click="run"
      >
        {{ t("aiKnowledge.retrieveTestRun") }}
      </el-button>
    </div>

    <div
      v-if="searched && !results.length"
      class="py-6 text-center text-sm text-(--el-text-color-secondary)"
    >
      {{ t("aiKnowledge.retrieveTestEmpty") }}
    </div>

    <div
      v-for="(hit, index) in results"
      :key="`${hit.path}-${hit.chunk_index}`"
      class="rounded-lg border border-(--el-border-color-lighter) p-3"
    >
      <div class="mb-1 flex flex-wrap items-center gap-2 text-sm">
        <el-tag size="small" type="info" effect="plain">
          #{{ index + 1 }}
        </el-tag>
        <span class="font-medium">{{ hit.title }}</span>
        <el-tag size="small" effect="plain">
          {{ t("aiKnowledge.retrieveTestScore") }}: {{ hit.score.toFixed(3) }}
        </el-tag>
        <el-tag size="small" effect="plain" type="success">
          {{ t("aiKnowledge.chunkLabel", { n: hit.chunk_index + 1 }) }}
        </el-tag>
      </div>
      <div class="mb-1 text-xs text-(--el-text-color-secondary) break-all">
        {{ hit.path }}
      </div>
      <pre
        class="m-0 overflow-auto whitespace-pre-wrap bg-(--el-fill-color-light) p-2 text-xs/relaxed break-all rounded-md"
        >{{ hit.preview }}</pre>
    </div>
  </div>
</template>
