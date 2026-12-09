<script lang="ts" setup>
import type { BaseApi } from "@/api/base";
import type { RecordType } from "plus-pro-components";
import { useI18n } from "vue-i18n";
import {
  PureTableBar,
  type PureTableBarProps
} from "@/components/RePureTableBar";
import type { TableBarChangePayload } from "@/components/RePureTableBar";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import Delete from "~icons/ep/delete";
import ButtonOperation, {
  ButtonsCallBackParams,
  type OperationButtonsRow,
  type OperationProps
} from "./ButtonOperation";
import SavedViews from "./SavedViews.vue";
import AdvancedFilterEntry from "./AdvancedFilterEntry.vue";
import ReRecycleBin from "./ReRecycleBin.vue";
import type {
  ApiAuthProps,
  PageColumn,
  RecycleBinColumn
} from "../utils/types";

defineOptions({ name: "ListToolbar" });

/**
 * 列表页工具栏整行（自 index.vue 抽出，行数门禁）：表格卡内与表格并列的工具栏
 * 一侧——标题 / 选中态、批量删除、高级筛选、我的视图、工具栏按钮组、回收站入口
 * 与页面自定义按钮（barButtons）。状态全部由页面壳持有，本组件只做展示与事件上抛。
 */
defineProps<{
  /** 显式传入时优先于路由标题；页面头开启且未显式传入时不渲染（避免同文重复） */
  title?: string;
  pageTitle: string;
  pageHead: boolean;
  localeName: string;
  /** 表格列元数据（工具栏列设置的数据源，面板行序跟随它） */
  listColumns: PageColumn[];
  pureTableBarProps: Partial<PureTableBarProps>;
  loadingStatus: boolean;
  selectedNum: number;
  batchDeleteLoading: boolean;
  auth: Partial<ApiAuthProps>;
  advancedFilter?: boolean;
  savedViews?: boolean;
  /** 元数据是否到达（我的视图默认视图的套用时机依赖它） */
  searchMetaReady: boolean;
  /** 表格实际渲染的列（高级筛选与我的视图的可选字段来源） */
  dynamicColumns: PageColumn[];
  tableBarButtons: OperationButtonsRow[];
  tableBarButtonsProps: Partial<OperationProps>;
  recycleBinEnabled: boolean;
  recycleBinApi: BaseApi;
  recycleBinColumns: RecycleBinColumn[];
  canRecycleRestore: boolean;
  canRecyclePurge: boolean;
}>();

/** 检索条件：高级筛选入口经 v-model 写回，我的视图以它为条件来源；归属页面壳 */
const searchFields = defineModel<RecordType>("searchFields", {
  required: true
});

const { t } = useI18n();

/** 上抛给页面壳的 change 载荷（列集合 / 尺寸 / 渲染类名），列按页面壳契约标注 */
type ToolbarChangePayload = {
  dynamicColumns: PageColumn[];
  size: string;
  renderClass: string;
};

const emit = defineEmits<{
  refresh: [];
  change: [payload: ToolbarChangePayload];
  fullscreen: [value: boolean];
  /** 选中态条的「取消」 */
  cancelSelection: [];
  /** 批量删除的二次确认通过 */
  batchDelete: [];
  /** 高级筛选条件已写回，请求刷新列表 */
  search: [];
  applySavedView: [conditions: RecordType];
  clickAction: [data: ButtonsCallBackParams];
  /** 回收站数据变动（恢复 / 彻底删除），需刷新列表 */
  recycleChanged: [];
}>();

/**
 * 工具栏 change 原对象上抛。工具栏按 pure-admin 的列类型标注载荷，而其中的列
 * 是页面壳 listColumns 的工作副本，故按页面壳契约（PageColumn）收窄标注。
 */
const forwardChange = (payload: TableBarChangePayload) =>
  emit("change", payload as ToolbarChangePayload);
</script>

<template>
  <el-scrollbar class="max-h-15!">
    <PureTableBar
      :columns="listColumns"
      v-bind="pureTableBarProps"
      :refresh-loading="loadingStatus"
      @refresh="emit('refresh')"
      @change="forwardChange"
      @fullscreen="value => emit('fullscreen', value)"
    >
      <template #title>
        <el-space>
          <!-- 页面头开启时标题已在页头呈现；工具栏标题仅在页面显式传
               title 或关闭页头时渲染，避免同文重复 -->
          <p
            v-if="title || !pageHead"
            class="font-semibold text-base truncate mr-3"
          >
            {{ title ?? pageTitle }}
          </p>
          <div
            v-if="selectedNum > 0"
            v-motion-fade
            class="bg-(--el-fill-color-light) h-10 m-2 pl-4 pr-2 flex items-center rounded-md max-w-60 shrink-0"
          >
            <span class="text-fg-subtle text-base truncate min-w-0">
              {{ t("buttons.selected", { count: selectedNum }) }}
            </span>
            <el-button
              text
              type="primary"
              class="shrink-0"
              @click="emit('cancelSelection')"
            >
              {{ t("buttons.cancel") }}
            </el-button>
          </div>
        </el-space>
      </template>
      <template #buttons>
        <div class="plus-toolbar-actions">
          <div v-if="selectedNum > 0" v-motion-fade class="flex">
            <el-popconfirm
              v-if="auth.batchDestroy"
              :title="t('buttons.batchDeleteConfirm', { count: selectedNum })"
              @confirm="emit('batchDelete')"
            >
              <template #reference>
                <el-button
                  :icon="useRenderIcon(Delete)"
                  :loading="batchDeleteLoading"
                  plain
                  type="danger"
                >
                  {{ t("buttons.batchDestroy") }}
                </el-button>
              </template>
            </el-popconfirm>
          </div>
          <advanced-filter-entry
            v-if="advancedFilter && auth?.list"
            v-model="searchFields"
            :columns="dynamicColumns as never"
            @applied="emit('search')"
          />
          <saved-views
            v-if="savedViews && auth?.list"
            :conditions="searchFields"
            :ready="searchMetaReady"
            :columns="dynamicColumns as never"
            @apply="conditions => emit('applySavedView', conditions)"
          />
          <button-operation
            :show-number="99"
            v-bind="tableBarButtonsProps"
            :buttons="tableBarButtons"
            @clickAction="data => emit('clickAction', data)"
          />
          <re-recycle-bin
            v-if="recycleBinEnabled"
            :api="recycleBinApi"
            :locale-name="localeName"
            :columns="recycleBinColumns"
            :can-restore="canRecycleRestore"
            :can-purge="canRecyclePurge"
            @changed="emit('recycleChanged')"
          />
          <slot name="barButtons" />
        </div>
      </template>
    </PureTableBar>
  </el-scrollbar>
</template>

<style lang="scss" scoped>
/* 工具栏动作区统一间距：直接子元素（按钮组件 / 回收站包裹层 / 页面插槽）一律
   用容器 gap 间隔；清掉 EP「相邻按钮左右边距」与组件根的历史 mr-3 零散边距，
   避免「跨组件包裹层（如回收站 span）相邻按钮丢间距」与「双份边距」并存。 */
.plus-toolbar-actions {
  display: flex;
  gap: var(--space-3);
  align-items: center;

  :deep(.el-button + .el-button) {
    margin-left: 0;
  }
}
</style>
