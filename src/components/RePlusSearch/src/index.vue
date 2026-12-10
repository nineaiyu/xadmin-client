<script lang="ts" setup>
import { computed, ref, watch } from "vue";
import { usePlusSearch } from "./hooks";
import type { PlusSearchProps } from "./types";
import { deviceDetection } from "@pureadmin/utils";

defineOptions({
  name: "RePlusSearch"
});

const props = withDefaults(defineProps<PlusSearchProps>(), {
  api: undefined,
  isTree: false,
  multiple: true,
  localeName: "",
  listColumnsFormat: undefined,
  searchColumnsFormat: undefined,
  baseColumnsFormat: undefined,
  pagination: () => ({}),
  valueProps: () => ({
    value: "pk",
    label: "name"
  })
});

const selectValue = defineModel<object | object[] | string>();

/** 已选数量：多选为数组长度，单选 0/1（底栏提示用） */
const selectedCount = computed(() => {
  const v = selectValue.value;
  return Array.isArray(v) ? v.length : v ? 1 : 0;
});

const emit = defineEmits<{
  /** 选中值变化：透传 defineModel 的当前值 */
  change: [value: object | object[] | string | undefined];
}>();

const selectRef = ref();
const tableRef = ref();
const {
  t,
  defaultPagination,
  onSure,
  onClear,
  rowStyle,
  removeTag,
  searchComplete,
  handleRowClick,
  handleSelectionChange
} = usePlusSearch(selectRef, tableRef, selectValue, props);

watch(
  () => selectValue.value,
  () => {
    emit("change", selectValue.value);
  },
  {
    deep: true,
    immediate: true
  }
);
</script>

<template>
  <el-select
    ref="selectRef"
    v-model="selectValue"
    popper-class="search-picker-popper"
    :max-collapse-tags="10"
    :value-key="props.valueProps.value"
    clearable
    collapse-tags
    collapse-tags-tooltip
    :multiple="multiple"
    @clear="onClear"
    @visible-change="
      val => {
        if (val) {
          tableRef?.handleGetData();
        }
      }
    "
    @remove-tag="removeTag"
  >
    <template #label="{ value }">
      <el-tag type="primary">{{ value?.label }}</el-tag>
    </template>
    <template #empty>
      <div class="search-picker__panel">
        <div class="search-picker__table">
          <div
            :class="['pr-4', 'pl-4', deviceDetection() ? 'w-screen' : 'w-300']"
          >
            <RePlusPage
              ref="tableRef"
              :api="api"
              :isTree="isTree"
              :auth="{ list: true }"
              :immediate="false"
              :operation="false"
              :pagination="defaultPagination"
              :pureTableProps="{
                adaptive: false,
                height: 'clamp(260px, 44vh, 460px)',
                rowStyle: rowStyle
              }"
              :tableBar="false"
              :locale-name="localeName"
              :selection="multiple"
              :listColumnsFormat="listColumnsFormat"
              :baseColumnsFormat="baseColumnsFormat"
              :searchColumnsFormat="searchColumnsFormat"
              @searchComplete="searchComplete"
              @selectionChange="handleSelectionChange"
              @rowClick="handleRowClick"
            />
          </div>
        </div>

        <div class="search-picker__footer">
          <span class="text-xs text-(--el-text-color-secondary)">
            {{ t("labels.selectedCount", { count: selectedCount }) }}
          </span>
          <el-button type="primary" size="small" @click="onSure">
            {{ t("labels.sure") }}
          </el-button>
        </div>
      </div>
    </template>
  </el-select>
</template>
<style lang="scss" scoped>
:deep(.pb-2) {
  padding-bottom: 0;
}

:deep(.m-4) {
  margin: 0;
}

/* 浮层内约束高度：表格区滚动、底栏常驻，避免选择器在大表单/小视口下把
   「确定」按钮顶出视口（webkit 与 chromium 均复现）。 */
.search-picker__panel {
  display: flex;
  flex-direction: column;
  max-height: min(42vh, 360px);
  max-height: min(42dvh, 360px);
  overflow: hidden;
}

.search-picker__table {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
}

/* 底栏：已选数量 + 确定（替换旧版绝对定位浮钮，不再压住表格/分页） */
.search-picker__footer {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-4) var(--space-3);
  border-top: 1px solid var(--divider);
}
</style>

<style lang="scss">
/* 实体选择器弹层（省略 scoped：popper 传送到 body，scoped 选择器作用不到）。
   大尺寸浮层内嵌搜索 + 表格，与页面卡片同底色时默认轻雾化投影几乎不可见，
   改用浮层级投影（--shadow-float，明暗成对）+ 描边 + 大圆角，形成清晰层级。
   双类选择器与 EP 的 .el-popper.is-light 同特异性，靠加载顺序（组件样式在
   EP 主题之后）取胜，避免 !important。 */
.el-popper.search-picker-popper {
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-float);
}
</style>
