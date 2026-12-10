<script lang="ts" setup>
import { onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { getDictTypes } from "@/utils/dict";
import { message } from "@/utils/message";
import type { FieldRow, TableColumn } from "./flowConfig";

/**
 * 表单字段属性弹窗：占位符 / 长度 / 数值范围 / 多选 / 字典 / 选项 / 明细列。
 *
 * 选项类控件 options 与 dict 互斥（服务端同口径校验）；明细子表的列以
 * 「key,label,type」逐行编辑，type ∈ text/textarea/number/date/select。
 */
defineOptions({ name: "ApprovalFlowFieldProps" });

const props = defineProps<{ field: FieldRow }>();
const { t } = useI18n();

const local = reactive({
  placeholder: props.field.placeholder ?? "",
  maxLength: props.field.maxLength ?? null,
  min: props.field.min ?? null,
  max: props.field.max ?? null,
  multiple: !!props.field.multiple,
  dict: props.field.dict ?? "",
  optionsText: (props.field.options ?? "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean)
    .join("\n"),
  columnsText: (props.field.columns ?? [])
    .map(column => `${column.key},${column.label},${column.type}`)
    .join("\n")
});

const optioned = ["select", "radio", "checkbox"].includes(props.field.type);

/** 字典类型候选：无字典管理权限时降级为空（回退为手填 code 的输入框） */
const dictTypeOptions = ref<Array<{ code: string; label: string }>>([]);
onMounted(async () => {
  dictTypeOptions.value = await getDictTypes();
});

function parseColumns(): TableColumn[] {
  return local.columnsText
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [key = "", label = "", type = "text"] = line
        .split(",")
        .map(part => part.trim());
      return { key, label: label || key, type: type || "text" };
    });
}

function getPayload(): FieldRow | null {
  const options = local.optionsText
    .split(/[\n,]/)
    .map(item => item.trim())
    .filter(Boolean);
  const dict = local.dict.trim();
  if (optioned && !dict && !options.length) {
    message(t("systemApprovalFlow.fieldOptionListRequired"), { type: "error" });
    return null;
  }
  if (optioned && dict && options.length) {
    message(t("systemApprovalFlow.fieldDictConflict"), { type: "error" });
    return null;
  }
  const columns = props.field.type === "table" ? parseColumns() : undefined;
  if (columns && !columns.length) {
    message(t("systemApprovalFlow.fieldColumnsRequired"), { type: "error" });
    return null;
  }
  return {
    ...props.field,
    placeholder: local.placeholder.trim(),
    maxLength: local.maxLength,
    min: local.min,
    max: local.max,
    multiple: local.multiple,
    dict,
    options: options.join(","),
    columns
  };
}

defineExpose({ getPayload });
</script>

<template>
  <div>
    <el-form label-width="100px">
      <el-form-item :label="t('systemApprovalFlow.fieldPlaceholderProp')">
        <el-input
          v-model="local.placeholder"
          maxlength="64"
          :placeholder="t('systemApprovalFlow.fieldPlaceholderHint')"
        />
      </el-form-item>
      <el-form-item
        v-if="['text', 'textarea'].includes(field.type)"
        :label="t('systemApprovalFlow.fieldMaxLength')"
      >
        <el-input-number
          v-model="local.maxLength"
          :min="1"
          :max="10000"
          controls-position="right"
        />
      </el-form-item>
      <el-form-item
        v-if="field.type === 'number'"
        :label="t('systemApprovalFlow.fieldMinMax')"
      >
        <div class="flex gap-2 w-full">
          <el-input-number
            v-model="local.min"
            controls-position="right"
            class="flex-1"
          />
          <el-input-number
            v-model="local.max"
            controls-position="right"
            class="flex-1"
          />
        </div>
      </el-form-item>
      <el-form-item
        v-if="field.type === 'user'"
        :label="t('systemApprovalFlow.fieldMultiple')"
      >
        <el-switch v-model="local.multiple" />
      </el-form-item>
      <template v-if="optioned">
        <el-form-item :label="t('systemApprovalFlow.fieldDictCode')">
          <el-select
            v-if="dictTypeOptions.length"
            v-model="local.dict"
            filterable
            allow-create
            clearable
            default-first-option
            class="w-full"
            :placeholder="t('systemApprovalFlow.fieldDictHint')"
          >
            <el-option
              v-for="item in dictTypeOptions"
              :key="item.code"
              :label="`${item.label}（${item.code}）`"
              :value="item.code"
            />
          </el-select>
          <el-input
            v-else
            v-model="local.dict"
            :placeholder="t('systemApprovalFlow.fieldDictHint')"
          />
        </el-form-item>
        <el-form-item :label="t('systemApprovalFlow.fieldOptionList')">
          <el-input
            v-model="local.optionsText"
            type="textarea"
            :rows="4"
            :placeholder="t('systemApprovalFlow.fieldOptionListHint')"
            :disabled="!!local.dict.trim()"
          />
        </el-form-item>
      </template>
      <el-form-item
        v-if="field.type === 'table'"
        :label="t('systemApprovalFlow.fieldColumns')"
      >
        <el-input
          v-model="local.columnsText"
          type="textarea"
          :rows="5"
          :placeholder="t('systemApprovalFlow.fieldColumnsHint')"
        />
      </el-form-item>
    </el-form>
  </div>
</template>
