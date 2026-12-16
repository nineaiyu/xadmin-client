<template>
  <div class="w-full">
    <el-input
      v-model="phone"
      required
      clearable
      :disabled="disabled"
      :aria-label="t('phoneInput.number')"
      @input="onInputChange"
    >
      <template v-slot:prepend>
        <el-select
          v-model="selectedCode"
          :disabled="disabled"
          filterable
          class="w-40"
          default-first-option
          :aria-label="t('phoneInput.regionCode')"
          @change="onCodeChange"
        >
          <el-option
            v-for="country in countries"
            :key="country.value"
            :label="`${country.name} ${country.value}`"
            :value="country.value"
          >
            <span class="country-name">{{ country.name }}</span>
            <span class="float-right text-sm">{{ country.value }}</span>
          </el-option>
          <template #label>{{ selectedLabel }}</template>
        </el-select>
      </template>
    </el-input>
  </div>
</template>

<script lang="ts" setup>
import { isSuccess } from "@/api/types";
import { computed, onMounted, ref, watch } from "vue";
import { countriesApi } from "@/api/common";
import { useI18n } from "vue-i18n";
import type { PhoneInputProps } from "../utils/types";
defineOptions({ name: "PhoneInput" });

// 可访问名：手机号输入与区号下拉各自独立取名（表单里的 el-form-item 标签
// 只关联到外层 el-input，prepend 内的 filterable select 需要显式 aria-label）
const { t } = useI18n();

type CountryOption = { name: string; value: string };

const DEFAULT_COUNTRY: CountryOption = { name: "China", value: "+86" };

// 模块级缓存：一次会话只拉一次国家区号列表（多字段挂载不重复请求）
let countriesCache: CountryOption[] | undefined;
let countriesRequest: Promise<CountryOption[]> | undefined;

function loadCountries(): Promise<CountryOption[]> {
  if (countriesCache) return Promise.resolve(countriesCache);
  if (!countriesRequest) {
    countriesRequest = countriesApi()
      .then(res => {
        if (!isSuccess(res)) return [DEFAULT_COUNTRY];
        // 同一区号可能对应多个国家/地区（如 +1）：按区号去重，保留下拉首项
        const seen = new Set<string>();
        return res.data
          .map(item => ({
            name: `${item.flag} ${item.name}`,
            value: item.phone_code
          }))
          .filter(item => {
            if (seen.has(item.value)) return false;
            seen.add(item.value);
            return true;
          });
      })
      .catch(() => [DEFAULT_COUNTRY])
      .then(options => {
        countriesCache = options;
        countriesRequest = undefined;
        return options;
      });
  }
  return countriesRequest;
}

const value = defineModel<PhoneInputProps>({
  default: () => ({ code: "+86", phone: "" })
});
defineProps({
  disabled: {
    type: Boolean
  }
});

const selectedCode = ref(value.value?.code || DEFAULT_COUNTRY.value);
const countries = ref<CountryOption[]>([DEFAULT_COUNTRY]);

const phone = computed({
  get: () => String(value.value?.phone ?? ""),
  set: phoneValue => {
    value.value = { code: selectedCode.value, phone: phoneValue };
  }
});

const selectedLabel = computed(() => {
  const country = countries.value.find(
    item => item.value === selectedCode.value
  );
  return country ? `${country.name} ${country.value}` : selectedCode.value;
});

const emit = defineEmits<{
  change: [values: PhoneInputProps];
}>();

onMounted(() => {
  loadCountries().then(options => {
    countries.value = options;
  });
});

watch(
  () => value.value?.code,
  code => {
    if (code && code !== selectedCode.value) selectedCode.value = code;
  }
);

const onCodeChange = () => {
  onInputChange();
};

/** 提交净化后的 {code, phone}：不含国家显示名等展示键 */
const onInputChange = () => {
  const payload = {
    code: selectedCode.value,
    phone: String(value.value?.phone ?? "")
  };
  value.value = payload;
  emit("change", payload);
};
</script>

<style scoped>
.country-name {
  display: inline-block;
  width: 150px;
  padding-right: var(--space-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
