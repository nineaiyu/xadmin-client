<script lang="ts" setup>
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import DataTable from "@/components/DataTable";
import UploadFiles from "@/components/RePlusPage/src/components/UploadFiles.vue";
import { searchUserApi } from "@/api/system/search";
import { isSuccess } from "@/api/types";
import { createRequestSeqGuard } from "@/utils/requestSeq";

/**
 * 审批流程发起表单的控件渲染（按 form_schema 控件类型分发）。
 *
 * 控件面与流程定义保持一致：text/textarea/number/date/daterange/select/radio/
 * checkbox/switch/upload/table/user；选项类控件由父组件解析 options 或字典
 * （dictOptions）。上传值统一落文件 pk 数组，便于后端按 id 校验。
 */
defineOptions({ name: "ApprovalFlowFormField" });

type FieldSchema = {
  key: string;
  label?: string;
  type?: string;
  required?: boolean;
  options?: string[];
  dict?: string;
  placeholder?: string;
  max_length?: number;
  min?: number;
  max?: number;
  multiple?: boolean;
  columns?: Array<{ key: string; label: string; type: string }>;
};

const props = defineProps<{
  field: FieldSchema;
  modelValue: unknown;
  /** 选项类控件的可选项（options 或字典解析结果；字典 value 允许为空值） */
  dictOptions?: Array<{ label: string; value: string | null }>;
}>();
const emit = defineEmits<{ "update:modelValue": [value: unknown] }>();

const { t } = useI18n();

const optionEntries = computed(() => {
  if (props.dictOptions?.length) {
    return props.dictOptions.map(option => ({
      label: option.label,
      value: String(option.value ?? "")
    }));
  }
  return (props.field.options ?? []).map(option => ({
    label: String(option),
    value: String(option)
  }));
});

/** 绑定字典但字典为空（未维护/已停用）：提示维护，提交侧由后端 fail-closed */
const dictEmpty = computed(
  () =>
    !!props.field.dict &&
    Array.isArray(props.dictOptions) &&
    props.dictOptions.length === 0
);

/* ---------------- 选人控件（远程搜索用户名） ---------------- */

type UserOption = { username: string; label: string };
const userOptions = ref<UserOption[]>([]);
const userLoading = ref(false);
const userSearchSeq = createRequestSeqGuard();

function ensureUserOption(username: string) {
  if (!username) return;
  if (!userOptions.value.some(item => item.username === username)) {
    userOptions.value.push({ username, label: username });
  }
}

async function searchUsers(query: string) {
  if (!query) return;
  const ticket = userSearchSeq.start();
  userLoading.value = true;
  try {
    const res = await searchUserApi
      .list({ page: 1, size: 20, username: query })
      .catch(() => null);
    if (!userSearchSeq.isLatest(ticket)) return;
    if (res && isSuccess(res) && res.data) {
      const rows =
        (
          res.data as {
            results?: Array<{ username: string; nickname?: string }>;
          }
        ).results ?? [];
      userOptions.value = rows.map(user => ({
        username: user.username,
        label: user.nickname
          ? `${user.nickname}(${user.username})`
          : user.username
      }));
    }
  } finally {
    // 仅最新一次请求负责收口 loading：过期响应后到不得提前关掉新请求的加载态
    if (userSearchSeq.isLatest(ticket)) userLoading.value = false;
  }
}

const selectedUsers = computed<string[]>(() => {
  const raw = props.modelValue;
  if (Array.isArray(raw)) return raw.map(item => String(item));
  return raw ? [String(raw)] : [];
});

function onUsersChange(value: unknown) {
  if (props.field.multiple) {
    emit("update:modelValue", Array.isArray(value) ? value.map(String) : []);
  } else {
    emit("update:modelValue", value ? String(value) : "");
  }
}

/* ---------------- 上传控件（值 = 文件 pk 数组） ---------------- */

const fileItems = computed(() => {
  const raw = props.modelValue;
  const pks = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return pks.map(pk => ({ pk: pk as number | string }));
});

function onUploadChange(items: unknown) {
  const list = Array.isArray(items) ? items : items ? [items] : [];
  emit(
    "update:modelValue",
    list
      .map((item: { pk?: number | string }) => item.pk)
      .filter(pk => pk != null)
  );
}

/* ---------------- 明细子表 ---------------- */

const rows = computed<Record<string, unknown>[]>(() =>
  Array.isArray(props.modelValue)
    ? (props.modelValue as Record<string, unknown>[])
    : []
);

function addRow() {
  const row: Record<string, unknown> = {};
  for (const column of props.field.columns ?? []) {
    row[column.key] = "";
  }
  emit("update:modelValue", [...rows.value, row]);
}

function removeRow(index: number) {
  const next = rows.value.slice();
  next.splice(index, 1);
  emit("update:modelValue", next);
}

const placeholderOf = computed(
  () => props.field.placeholder || t("systemApprovalInstance.fieldPlaceholder")
);
</script>

<template>
  <el-input
    v-if="field.type === 'text'"
    :model-value="modelValue as string"
    :maxlength="field.max_length"
    :placeholder="placeholderOf"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <el-input
    v-else-if="field.type === 'textarea'"
    :model-value="modelValue as string"
    type="textarea"
    :rows="3"
    :maxlength="field.max_length"
    :placeholder="placeholderOf"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <el-input-number
    v-else-if="field.type === 'number'"
    :model-value="modelValue as number"
    :min="field.min ?? undefined"
    :max="field.max ?? undefined"
    controls-position="right"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <el-date-picker
    v-else-if="field.type === 'date'"
    :model-value="modelValue as string"
    type="date"
    value-format="YYYY-MM-DD"
    :placeholder="placeholderOf"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <el-date-picker
    v-else-if="field.type === 'daterange'"
    :model-value="modelValue as string[]"
    type="daterange"
    value-format="YYYY-MM-DD"
    :start-placeholder="t('dform.rangeStart')"
    :end-placeholder="t('dform.rangeEnd')"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <el-select
    v-else-if="field.type === 'select'"
    :model-value="modelValue as string"
    :placeholder="dictEmpty ? t('dform.dictEmpty') : placeholderOf"
    clearable
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-option
      v-for="option in optionEntries"
      :key="option.value"
      :label="option.label"
      :value="option.value"
    />
  </el-select>
  <el-radio-group
    v-else-if="field.type === 'radio'"
    :model-value="modelValue as string"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-radio
      v-for="option in optionEntries"
      :key="option.value"
      :value="option.value"
    >
      {{ option.label }}
    </el-radio>
    <span
      v-if="dictEmpty"
      class="text-(--el-text-color-secondary)"
      data-testid="flow-field-dict-empty"
    >
      {{ t("dform.dictEmpty") }}
    </span>
  </el-radio-group>
  <el-checkbox-group
    v-else-if="field.type === 'checkbox'"
    :model-value="(modelValue as string[]) ?? []"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-checkbox
      v-for="option in optionEntries"
      :key="option.value"
      :value="option.value"
    >
      {{ option.label }}
    </el-checkbox>
    <span
      v-if="dictEmpty"
      class="text-(--el-text-color-secondary)"
      data-testid="flow-field-dict-empty"
    >
      {{ t("dform.dictEmpty") }}
    </span>
  </el-checkbox-group>
  <el-switch
    v-else-if="field.type === 'switch'"
    :model-value="modelValue as boolean"
    @update:model-value="emit('update:modelValue', $event)"
  />
  <UploadFiles
    v-else-if="field.type === 'upload'"
    :model-value="fileItems"
    multiple
    @change="onUploadChange"
  />
  <el-select
    v-else-if="field.type === 'user'"
    :model-value="field.multiple ? selectedUsers : (selectedUsers[0] ?? '')"
    :multiple="field.multiple"
    filterable
    remote
    allow-create
    default-first-option
    reserve-keyword
    clearable
    :remote-method="searchUsers"
    :loading="userLoading"
    :placeholder="placeholderOf"
    class="w-full"
    @focus="selectedUsers.forEach(ensureUserOption)"
    @update:model-value="onUsersChange"
  >
    <el-option
      v-for="user in userOptions"
      :key="user.username"
      :label="user.label"
      :value="user.username"
    />
  </el-select>
  <div v-else-if="field.type === 'table'" class="w-full">
    <DataTable
      :data="rows"
      size="small"
      border
      :label="field.label || field.key"
    >
      <el-table-column
        v-for="column in field.columns ?? []"
        :key="column.key"
        :label="column.label"
        min-width="120"
      >
        <template #default="{ row }">
          <el-input-number
            v-if="column.type === 'number'"
            v-model="row[column.key] as number"
            size="small"
            controls-position="right"
          />
          <el-date-picker
            v-else-if="column.type === 'date'"
            v-model="row[column.key] as string"
            type="date"
            value-format="YYYY-MM-DD"
            size="small"
          />
          <el-input v-else v-model="row[column.key] as string" size="small" />
        </template>
      </el-table-column>
      <el-table-column :label="t('dform.actions')" width="70">
        <template #default="{ $index }">
          <el-button link type="danger" size="small" @click="removeRow($index)">
            {{ t("dform.delete") }}
          </el-button>
        </template>
      </el-table-column>
    </DataTable>
    <el-button class="mt-1" size="small" type="primary" plain @click="addRow">
      {{ t("dform.addRow") }}
    </el-button>
  </div>
  <el-input
    v-else
    :model-value="modelValue as string"
    :placeholder="placeholderOf"
    class="w-full"
    @update:model-value="emit('update:modelValue', $event)"
  />
</template>
