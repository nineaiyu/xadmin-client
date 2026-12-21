<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@/utils/message";
import type {
  KnowledgeBinaryType,
  UploadPayload
} from "../utils/knowledgePayload";

/**
 * 上传知识库文档：文本入库，不落文件系统。
 *
 * - .md/.markdown/.txt/.csv：浏览器 FileReader 读取为文本填充到编辑区，用户可再编辑
 *   后提交——与直接粘贴文本走同一接口（同名覆盖更新）；
 * - .pdf/.docx/.xlsx（7.3 文档解析扩展）：浏览器无法读文本，走 base64 二进制载荷，
 *   服务端解析为纯文本入库（解析失败/扫描件给可读报错）。二进制文件**不可编辑**，
 *   编辑区展示「已选择文件」状态；
 * - **批量上传**：一次选择多个文件时进入批量队列（逐个按单文档接口提交），
 *   编辑区让位给文件列表（可移除），分类统一应用到本批；
 * - 分类（category）为自由文本分组，空 = 未分类。
 *
 * 表单契约：`getPayload()` / `getBatchPayloads()` 校验并返回载荷，
 * 返回 null 表示校验未过、调用方保持弹窗打开。
 */
defineOptions({ name: "KnowledgeUploadDialog" });

const { t } = useI18n();

const MAX_CONTENT = 200_000;
const MAX_BINARY_BYTES = 2 * 1024 * 1024;
const BINARY_TYPES = { pdf: "pdf", docx: "docx", xlsx: "xlsx" } as const;

const name = ref("");
const category = ref("");
const content = ref("");
/** 二进制文件态：选择 pdf/docx/xlsx 后填充（编辑区随之禁用） */
const binary = ref<{ type: KnowledgeBinaryType; base64: string } | null>(null);
/** 批量队列：多选文件时逐个收集（编辑区让位给列表） */
const batchFiles = ref<UploadPayload[]>([]);
const fileInput = ref<HTMLInputElement>();
/** 服务端解析/入库进行中：二进制文档解析耗时较长，给出明确等待提示 */
const submitting = ref(false);
const setSubmitting = (value: boolean) => {
  submitting.value = value;
};

const isBinaryPicked = computed(() => binary.value !== null);
const binaryTypeText = computed(() => binary.value?.type.toUpperCase() ?? "");

const pickFile = () => fileInput.value?.click();

const stripBase64Prefix = (dataUrl: string) =>
  dataUrl.slice(dataUrl.indexOf(",") + 1);

const readAsText = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = reject;
    reader.readAsText(file, "utf-8");
  });

const readAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(stripBase64Prefix(String(reader.result ?? "")));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

const extensionOf = (file: File) =>
  file.name.split(".").pop()?.toLowerCase() ?? "";

/** 单个文件 → 上传载荷（文本校验体积；二进制校验大小） */
async function fileToPayload(file: File): Promise<UploadPayload | null> {
  const extension = extensionOf(file);
  const baseName = file.name.replace(
    /\.(pdf|docx|xlsx|md|markdown|txt|csv)$/i,
    ""
  );
  if (extension in BINARY_TYPES) {
    if (file.size > MAX_BINARY_BYTES) {
      message(
        t("labels.labelValue", {
          label: file.name,
          value: t("aiKnowledge.binaryTooLarge")
        }),
        { type: "warning" }
      );
      return null;
    }
    return {
      name: baseName,
      file_type: extension as KnowledgeBinaryType,
      file_b64: await readAsBase64(file)
    };
  }
  const text = await readAsText(file);
  if (text.length > MAX_CONTENT) {
    message(
      t("labels.labelValue", {
        label: file.name,
        value: t("aiKnowledge.tooLarge")
      }),
      { type: "warning" }
    );
    return null;
  }
  return { name: baseName, content: text };
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  if (!files.length) return;

  if (files.length === 1) {
    // 单文件：保持既有行为（文本进入可编辑区 / 二进制展示已选择态）
    const file = files[0];
    const extension = extensionOf(file);
    batchFiles.value = [];
    if (extension in BINARY_TYPES) {
      if (file.size > MAX_BINARY_BYTES) {
        message(t("aiKnowledge.binaryTooLarge"), { type: "warning" });
        return;
      }
      binary.value = {
        type: extension as KnowledgeBinaryType,
        base64: await readAsBase64(file)
      };
      content.value = "";
      if (!name.value.trim())
        name.value = file.name.replace(/\.(pdf|docx|xlsx)$/i, "");
      return;
    }
    binary.value = null;
    content.value = await readAsText(file);
    if (!name.value.trim()) {
      name.value = file.name.replace(/\.(md|markdown|txt|csv)$/i, "");
    }
    return;
  }

  // 多文件：批量队列模式（每项独立提交，分类随队列统一应用）
  const payloads = (
    await Promise.all(files.map(file => fileToPayload(file).catch(() => null)))
  ).filter((item): item is UploadPayload => item !== null);
  if (payloads.length) {
    batchFiles.value = payloads;
    binary.value = null;
    content.value = "";
    name.value = "";
  }
}

function removeBatchFile(index: number) {
  batchFiles.value.splice(index, 1);
}

/** 提交载荷（声明归 utils/knowledgePayload，打开方的提交底座复用同一份） */

/** 校验并生成提交载荷；校验失败返回 null（调用方保持弹窗打开） */
const getPayload = (): UploadPayload | null => {
  if (batchFiles.value.length) return null;
  if (!name.value.trim()) {
    message(t("aiKnowledge.required"), { type: "warning" });
    return null;
  }
  const withCategory = { category: category.value.trim() || undefined };
  if (binary.value) {
    return {
      name: name.value.trim(),
      file_type: binary.value.type,
      file_b64: binary.value.base64,
      ...withCategory
    };
  }
  if (!content.value.trim()) {
    message(t("aiKnowledge.required"), { type: "warning" });
    return null;
  }
  if (content.value.length > MAX_CONTENT) {
    message(t("aiKnowledge.tooLarge"), { type: "warning" });
    return null;
  }
  return { name: name.value.trim(), content: content.value, ...withCategory };
};

/** 批量载荷（多文件队列）：空数组表示非批量模式 */
const getBatchPayloads = (): UploadPayload[] =>
  batchFiles.value.map(payload => ({
    ...payload,
    category: category.value.trim() || undefined
  }));

defineExpose({ getPayload, getBatchPayloads, isBinaryPicked, setSubmitting });
</script>

<template>
  <div>
    <el-alert
      v-if="submitting"
      class="mb-2"
      :title="t('aiKnowledge.parsingHint')"
      type="info"
      :closable="false"
      show-icon
      data-testid="knowledge-upload-parsing"
    />
    <el-form label-width="90px">
      <el-form-item
        v-if="!batchFiles.length"
        :label="t('aiKnowledge.name')"
        required
      >
        <el-input
          v-model="name"
          maxlength="120"
          :placeholder="t('aiKnowledge.namePlaceholder')"
          data-testid="knowledge-name-input"
        />
      </el-form-item>
      <el-form-item :label="t('aiKnowledge.category')">
        <el-input
          v-model="category"
          maxlength="64"
          :placeholder="t('aiKnowledge.categoryPlaceholder')"
          data-testid="knowledge-category-input"
        />
      </el-form-item>
      <el-form-item :label="t('aiKnowledge.content')" required>
        <div class="w-full">
          <div class="mb-2 flex items-center gap-2">
            <el-button size="small" @click="pickFile">
              {{ t("aiKnowledge.chooseFile") }}
            </el-button>
            <span class="text-xs text-(--el-text-color-secondary)">
              {{ t("aiKnowledge.chooseFileTip") }}
            </span>
            <input
              ref="fileInput"
              type="file"
              accept=".md,.markdown,.txt,.csv,.pdf,.docx,.xlsx"
              multiple
              class="hidden"
              data-testid="knowledge-file-input"
              @change="onFileChange"
            />
          </div>
          <!-- 批量队列：文件名列表 + 移除（分类统一应用本批） -->
          <div v-if="batchFiles.length" class="flex flex-col gap-1.5">
            <el-alert
              type="info"
              :closable="false"
              show-icon
              :title="t('aiKnowledge.batchReady', { count: batchFiles.length })"
            />
            <div
              v-for="(item, index) in batchFiles"
              :key="`${item.name}-${index}`"
              class="flex-bc gap-2 rounded border border-(--el-border-color-lighter) px-2 py-1"
              :data-testid="`knowledge-batch-item-${index}`"
            >
              <span class="min-w-0 truncate text-sm">{{ item.name }}</span>
              <el-button
                link
                type="danger"
                size="small"
                @click="removeBatchFile(index)"
              >
                {{ t("buttons.delete") }}
              </el-button>
            </div>
          </div>
          <template v-else>
            <el-alert
              v-if="isBinaryPicked"
              class="mb-2"
              :title="t('aiKnowledge.binarySelected', { type: binaryTypeText })"
              type="info"
              :closable="false"
              data-testid="knowledge-binary-selected"
            />
            <el-input
              v-else
              v-model="content"
              type="textarea"
              :rows="14"
              :placeholder="t('aiKnowledge.contentPlaceholder')"
              data-testid="knowledge-content-input"
            />
          </template>
        </div>
      </el-form-item>
    </el-form>
  </div>
</template>
