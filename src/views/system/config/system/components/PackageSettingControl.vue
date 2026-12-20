<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { PackageSettingEntry } from "@/api/system/config/system";
import {
  isSecretConfigured,
  packageControlKind
} from "../utils/packageSettings";

defineOptions({ name: "PackageSettingControl" });

const props = defineProps<{
  entry: PackageSettingEntry;
  modelValue: unknown;
}>();

const emit = defineEmits<{
  "update:modelValue": [value: unknown];
}>();

const { t } = useI18n();

const kind = computed(() => packageControlKind(props.entry));

const secretPlaceholder = computed(() =>
  isSecretConfigured(props.entry)
    ? t("configSystem.pluginSettingsConfigured")
    : t("configSystem.pluginSettingsNotConfigured")
);

const textValue = computed(() =>
  typeof props.modelValue === "string" ? props.modelValue : ""
);

const numberValue = computed(() =>
  typeof props.modelValue === "number" ? props.modelValue : undefined
);

const booleanValue = computed(() => Boolean(props.modelValue));

const selectValue = computed(() => {
  const value = props.modelValue;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  return undefined;
});

const selectOptions = computed(() =>
  props.entry.enum.map((option, index) => ({
    key: index,
    label: String(option),
    value:
      typeof option === "string" ||
      typeof option === "number" ||
      typeof option === "boolean"
        ? option
        : String(option)
  }))
);

const onInput = (value: unknown) => emit("update:modelValue", value);
</script>

<template>
  <el-switch
    v-if="kind === 'switch'"
    :model-value="booleanValue"
    @update:model-value="onInput"
  />
  <el-input-number
    v-else-if="kind === 'number'"
    :model-value="numberValue"
    :min="entry.minimum"
    :max="entry.maximum"
    controls-position="right"
    class="w-full"
    @update:model-value="onInput"
  />
  <el-select
    v-else-if="kind === 'select'"
    :model-value="selectValue"
    class="w-full"
    @update:model-value="onInput"
  >
    <el-option
      v-for="option in selectOptions"
      :key="option.key"
      :label="option.label"
      :value="option.value"
    />
  </el-select>
  <el-input
    v-else-if="kind === 'secret'"
    :model-value="textValue"
    type="password"
    show-password
    :placeholder="secretPlaceholder"
    @update:model-value="onInput"
  />
  <el-input
    v-else-if="kind === 'json'"
    :model-value="textValue"
    type="textarea"
    :autosize="{ minRows: 2, maxRows: 8 }"
    @update:model-value="onInput"
  />
  <el-input
    v-else
    :model-value="textValue"
    clearable
    :maxlength="entry.max_length"
    @update:model-value="onInput"
  />
</template>
