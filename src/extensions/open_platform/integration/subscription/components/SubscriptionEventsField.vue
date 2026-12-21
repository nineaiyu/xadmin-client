<script lang="ts" setup>
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useI18n } from "vue-i18n";
import type { WebhookEvent } from "@/extensions/open_platform/api/task/webhook";

/**
 * 事件目录多选（元数据表单的 renderField 适配层）。
 *
 * 目录拉取失败时候选为空、必填规则无法满足，仅靠一次性的 toast 提示会把
 * 新建订阅卡在表单里；故在字段下方常驻失败说明 + 重试入口，并保留已选值
 * （服务端已有的事件 key 不回写、不清空）。
 */
defineOptions({
  name: "SubscriptionEventsField"
});

const props = defineProps<{
  modelValue: string[];
  /** 事件目录（ref 透传：重试成功后候选项随之刷新） */
  events: MaybeRefOrGetter<WebhookEvent[]>;
  /** 目录是否加载失败（ref 透传：重试成功后提示自动消失） */
  failed: MaybeRefOrGetter<boolean>;
  placeholder?: string;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: string[]];
  retry: [];
}>();

const { t } = useI18n();

const options = computed(() =>
  toValue(props.events).map(item => ({ label: item.label, value: item.key }))
);
const loadFailed = computed(() => toValue(props.failed));
</script>

<template>
  <div class="flex w-full flex-col gap-1">
    <el-select
      :model-value="modelValue"
      multiple
      filterable
      :placeholder="placeholder"
      class="w-full"
      @update:model-value="
        value => emit('update:modelValue', value as string[])
      "
    >
      <el-option
        v-for="item in options"
        :key="item.value"
        :label="item.label"
        :value="item.value"
      />
    </el-select>
    <div v-if="loadFailed" class="flex flex-wrap items-center gap-2">
      <span class="text-xs text-(--el-text-color-secondary)">
        {{ t("webhook.eventsLoadFailed") }}
      </span>
      <el-button link type="primary" size="small" @click="emit('retry')">
        {{ t("webhook.retry") }}
      </el-button>
    </div>
  </div>
</template>
