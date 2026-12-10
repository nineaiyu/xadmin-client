<script lang="ts" setup>
import tree from "./components/UserTree.vue";
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useUser } from "./utils/hook";
import { hasBatchSelection } from "@/views/system/components/batchSelection";
import { ReSplitPane } from "@/components/ReSplitPane";
import { useSplitPaneConfig } from "@/hooks/useSplitPaneConfig";

defineOptions({
  name: "SystemUser"
});

const treeRef = ref();

/**
 * 两列底边对齐：右侧列表根为内容高度（随搜索展开/收起与表格自适应变化），
 * 左侧部门树面板在分栏里会拉伸到分栏底，比右卡低出一截。运行时把左栏
 * 包装层高度同步为「右栏页面根底边 - 分栏顶」，两列底边始终齐平。
 */
const treeBoxRef = ref<HTMLElement>();
const listBoxRef = ref<HTMLElement>();
let treePaneSyncObserver: ResizeObserver | null = null;

/** RePlusPage 根元素：组件 $el 在根节点被 v-if 重建后会陈旧，统一走 DOM 现查 */
const listPageEl = () =>
  listBoxRef.value?.querySelector<HTMLElement>(".re-plus-page") ?? null;

/** 写后复验轮次上限：表格自适应可能在同步之后仍有一步调整，复验几帧直至稳定 */
let treeSyncVerifyPasses = 0;

const syncTreePaneHeight = () => {
  const paneR = listBoxRef.value;
  const pageEl = listPageEl();
  const box = treeBoxRef.value;
  if (!paneR || !pageEl || !box) return;
  // 完全复刻右栏页面根的盒子：左树卡片的上下边与右栏内容严格齐平
  const paneEl = paneR.closest(".splitter-pane") ?? paneR;
  const paneRect = paneEl.getBoundingClientRect();
  const pageRect = pageEl.getBoundingClientRect();
  const marginTop = Math.max(0, Math.round(pageRect.top - paneRect.top));
  const height = Math.max(0, Math.round(pageRect.height));
  if (height <= 0) return;
  if (Math.abs(box.getBoundingClientRect().height - height) > 1) {
    box.style.height = `${height}px`;
  }
  if (Math.abs((Number.parseFloat(box.style.marginTop) || 0) - marginTop) > 1) {
    box.style.marginTop = `${marginTop}px`;
  }
  // 中央分隔条同步收进卡片范围：它默认拉伸到分栏容器全高，会高出卡片上缘
  // 一截（表格卡上外边距外吸形成的 8px 落差）
  const resizerEl = paneEl.parentElement?.querySelector<HTMLElement>(
    ".splitter-pane-resizer"
  );
  if (resizerEl) {
    const marginBottom = Math.max(
      0,
      Math.round(paneRect.bottom - pageRect.bottom)
    );
    if (
      Math.abs(
        (Number.parseFloat(resizerEl.style.marginTop) || 0) - marginTop
      ) > 1
    ) {
      resizerEl.style.marginTop = `${marginTop}px`;
    }
    if (
      Math.abs(
        (Number.parseFloat(resizerEl.style.marginBottom) || 0) - marginBottom
      ) > 1
    ) {
      resizerEl.style.marginBottom = `${marginBottom}px`;
    }
  }
  if (treeSyncVerifyPasses < 3) {
    treeSyncVerifyPasses += 1;
    requestAnimationFrame(() => {
      treeSyncVerifyPasses -= 1;
      syncTreePaneHeight();
    });
  }
};

/** 已观察的右栏根元素（根被重建时重新挂接） */
let observedPageEl: HTMLElement | null = null;

/** 挂接/重建观察（右栏根元素随鉴权/元数据异步出现，且可能被 v-if 重建） */
const attachTreePaneSync = () => {
  if (typeof ResizeObserver === "undefined") return true;
  const pageEl = listPageEl();
  if (!pageEl) return false;
  if (pageEl !== observedPageEl) {
    treePaneSyncObserver?.disconnect();
    treePaneSyncObserver = new ResizeObserver(syncTreePaneHeight);
    treePaneSyncObserver.observe(pageEl);
    if (listBoxRef.value) treePaneSyncObserver.observe(listBoxRef.value);
    observedPageEl = pageEl;
    // 表格自适应的宽度稳定窗口（约 200ms）与元数据晚到后还有校正：定点补同步
    setTimeout(syncTreePaneHeight, 300);
    setTimeout(syncTreePaneHeight, 900);
    setTimeout(syncTreePaneHeight, 1800);
  }
  syncTreePaneHeight();
  return true;
};

// 右栏页面根出现后建立观察：其高度随搜索展开/收起、表格自适应、窗口变化而变。
// 组件实例 $el 非响应式，用 rAF 短轮询等待挂载（上限约 2s，超时放弃）。
onMounted(() => {
  const poll = (attempt: number) => {
    if (attachTreePaneSync() || attempt >= 120) return;
    requestAnimationFrame(() => poll(attempt + 1));
  };
  poll(0);
});

onBeforeUnmount(() => {
  treePaneSyncObserver?.disconnect();
  treePaneSyncObserver = null;
});

const { t } = useI18n();

const {
  api,
  auth,
  tableRef,
  treeData,
  treeLoading,
  addOrEditOptions,
  tableBarButtonsProps,
  operationButtonsProps,
  onTreeSelect,
  selectionChange,
  deviceDetection,
  listColumnsFormat,
  baseColumnsFormat
} = useUser();

const treePk = computed(() => {
  return tableRef.value?.searchFields?.dept;
});

// 左栏宽度持久化（默认 20%，约等于原 250px 固定宽；双击分隔条或点悬浮按钮重置）
const { percent, handleDragEnd } = useSplitPaneConfig("system/user", {
  defaultPercent: 20,
  minPercent: 10
});

/**
 * 列表页配置：桌面分栏与移动堆叠两分支共用同一份（避免双份维护漂移）。
 * 必须用 reactive：`addOrEditOptions` / 两个按钮组是 shallowRef，普通对象经
 * `v-bind` 传给子组件时不会解包，页面级表单定制与自定义按钮会整体失效。
 */
/** 勾选列 = 任一批量动作已授权（批删/批量更新/批量通知/批量打标） */
const selection = computed(() =>
  hasBatchSelection(auth, [
    "batchUpdate:SystemUser",
    "create:SystemNotice",
    "assign:Tag"
  ])
);

const plusPageProps = reactive({
  api,
  auth,
  addOrEditOptions,
  baseColumnsFormat,
  listColumnsFormat,
  localeName: "systemUser",
  operationButtonsProps,
  tableBarButtonsProps,
  selection
});
</script>

<template>
  <div>
    <template v-if="auth.list">
      <!-- 桌面：可拖拽分栏（宽度比例持久化到 WEB_SITE_CONFIG.SplitPanes） -->
      <ReSplitPane
        v-if="!deviceDetection()"
        v-model:percent="percent"
        :split-set="{ minPercent: 10, defaultPercent: 20, split: 'vertical' }"
        @drag-end="handleDragEnd"
      >
        <template #paneL>
          <div ref="treeBoxRef" class="h-full">
            <tree
              ref="treeRef"
              class="h-full"
              :pk="treePk"
              :treeData="treeData"
              :treeLoading="treeLoading"
              @tree-select="onTreeSelect"
            />
          </div>
        </template>
        <template #paneR>
          <div ref="listBoxRef" class="h-full">
            <RePlusPage
              ref="tableRef"
              v-bind="plusPageProps"
              saved-views
              advanced-filter
              recycleBin
              @selectionChange="selectionChange"
            />
          </div>
        </template>
      </ReSplitPane>
      <!-- 移动端：上下堆叠（部门树限高，用户列表紧随其后） -->
      <div v-else :class="['flex', 'justify-between', 'flex-wrap']">
        <tree
          ref="treeRef"
          :pk="treePk"
          :treeData="treeData"
          :treeLoading="treeLoading"
          class="w-full"
          compact
          @tree-select="onTreeSelect"
        />
        <RePlusPage
          ref="tableRef"
          v-bind="plusPageProps"
          :class="['w-full', 'mt-2']"
          saved-views
          advanced-filter
          recycleBin
          @selectionChange="selectionChange"
        />
      </div>
      <!-- 权限可视化：三层权限只读预览 + 数据权限试算（hook 经 addDrawer 打开） -->
    </template>
    <el-alert
      v-else
      type="warning"
      :closable="false"
      show-icon
      :title="t('plus.noListPermission')"
    />
  </div>
</template>
