<script lang="ts" setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  ref,
  shallowRef
} from "vue";
import { ensureWangEditorBoot } from "@/utils/wangEditorBoot";
import { useI18n } from "vue-i18n";

// 先注册附件插件、再加载只读编辑器组件，保持 wangeditor 栈留在懒加载 chunk
// （同 WangEditor.vue 的做法，见 src/utils/wangEditorBoot.ts）。样式也随组件懒加载：
// Markdown 公告只渲染 MarkdownView，不需要把 WangEditor 的样式带进当前 chunk。
const Editor = defineAsyncComponent(async () => {
  await import("@wangeditor/editor/dist/css/style.css");
  await ensureWangEditorBoot();
  return (await import("@wangeditor/editor-for-vue")).Editor;
});
// 本组件经通知 store 进入首屏闭包；MarkdownView 依赖 markdown-it（约 40KB gzip），
// 按需异步加载，避免所有用户为公告详情付出首屏体积。
const MarkdownView = defineAsyncComponent(
  () => import("@/components/MarkdownView")
);
import { NoticeChoices } from "@/constants/notice";
import { sanitizeHtml } from "@/utils/sanitize";
import { resolveMessageFormat } from "@/utils/noticeFormat";

interface FormItemProps {
  pk?: number;
  publish?: boolean;
  level?: { value: "primary" | "success" | "warning" | "danger" | "info" };
  title?: string;
  message_format?: { value?: string; label?: string } | string;
  message?: string;
  notice_type?: { value?: number; label?: string };
}

interface FormProps {
  formInline?: FormItemProps;
  hasPublish?: boolean;
}

const props = withDefaults(defineProps<FormProps>(), {
  hasPublish: () => false,
  formInline: () => ({
    pk: 0,
    title: "",
    publish: false,
    message: "",
    level: { value: "info" }
  })
});
const { t } = useI18n();

const formRef = ref();
const newFormInline = ref(props.formInline);
const editorRef = shallowRef();
const mode = "default";

function getRef() {
  return formRef.value;
}

defineExpose({ getRef });
const editorConfig = {
  readOnly: true
};

const handleCreated = (editor: unknown) => {
  // 记录 editor 实例，重要！
  editorRef.value = editor;
  loading.value = false;
};

// 组件销毁时，也及时销毁编辑器
onBeforeUnmount(() => {
  const editor = editorRef.value;
  if (editor == null) return;
  editor.destroy();
});

const loading = ref(true);

/** 系统通知内容以 v-html 渲染，展示前经 DOMPurify 净化（服务端 bleach 净化的兜底） */
const sanitizedMessage = computed(() =>
  sanitizeHtml(newFormInline.value?.message)
);

/** 正文格式：Markdown 走共享渲染器，其余（含存量数据）按 HTML 展示 */
const isMarkdown = computed(
  () => resolveMessageFormat(newFormInline.value?.message_format) === "markdown"
);
</script>

<template>
  <el-form ref="formRef" :model="newFormInline" label-width="90px">
    <el-card shadow="never">
      <template #header>
        <h2 class="inline-block mr-6">
          {{ newFormInline?.notice_type?.label }}
        </h2>
        <el-text :type="newFormInline.level?.value" size="large"
          >{{ newFormInline.title }}
        </el-text>
        <el-tag
          v-if="hasPublish"
          size="small"
          :type="newFormInline.publish ? 'success' : 'warning'"
          class="float-right"
          >{{
            newFormInline.publish ? t("labels.publish") : t("labels.unPublish")
          }}
        </el-tag>
      </template>
      <MarkdownView
        v-if="isMarkdown"
        class="notice-markdown"
        :content="newFormInline.message ?? ''"
      />
      <div
        v-else-if="newFormInline?.notice_type?.value === NoticeChoices.SYSTEM"
        v-html="sanitizedMessage"
      />
      <div v-else class="wangeditor">
        <Editor
          v-loading="loading"
          :model-value="sanitizedMessage"
          :defaultConfig="editorConfig"
          :mode="mode"
          class="min-h-125 overflow-y-hidden"
          @onCreated="handleCreated"
        />
      </div>
    </el-card>
  </el-form>
</template>

<style lang="scss" scoped>
/**
 * 只读展示区高度修正（同 WangEditor.vue 的说明）：Editor 的 style 落在组件 wrapper 上，
 * `.w-e-text-container` / `.w-e-scroll` 的 `height: 100%` 解析失败会退化为内容高度
 * （空内容约 52px），触发「编辑区域高度 < 300px …」告警。补 min-height 保持自适应增高。
 */
:deep(.w-e-text-container),
:deep(.w-e-text-container .w-e-scroll) {
  min-height: 500px;
}
</style>
