<script lang="ts" setup>
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import ReEmpty from "@/components/ReEmpty";
import { hasAuth } from "@/router/utils";
import { cardRenderHeight } from "@/utils/cardHeight";
import { cardColSpan, cardColSpanNarrow } from "./utils/span";
import { DASHBOARD_MAX_CARDS } from "./utils/cardLimits";
import { useDashboardView } from "./utils/useDashboardView";
import { useDashboardBoot } from "./utils/useDashboardBoot";
import { useDashboardEditSession } from "./utils/useDashboardEditSession";
import { useDashboardLive } from "./utils/useDashboardLive";
import { useCardImageExport } from "./utils/useCardImageExport";
import { useDashboardCardActions } from "./utils/useDashboardCardActions";
import { useDashboardToolbarActions } from "./utils/useDashboardToolbarActions";
// 门控包装：内部等 echarts 就绪后再挂载 ChartCard（useECharts 初始化时同步读 $echarts）
import { ChartCardAsync as ChartCard } from "./components/ChartCardAsync";
import CardDrillDrawer from "./components/CardDrillDrawer.vue";
import CardHeaderActions from "./components/CardHeaderActions.vue";
import DashboardToolbar from "./components/DashboardToolbar.vue";

defineOptions({
  name: "DataDashboard"
});

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const canEdit = hasAuth("partialUpdate:DataDashboard");
const canCreate = hasAuth("create:DataDashboard");
const canDestroy = hasAuth("destroy:DataDashboard");
/** 展板路由（meta.kiosk）：隐藏全部编辑/选择工具栏，只读自动刷新 */
const kiosk = computed(() => route.meta?.kiosk === true);

// ---- 展示态（清单/选中/分享/数据集目录/刷新信号）：切盘收口由编辑态注册 ----
const view = useDashboardView({ t, route, router });
const { current, dashboards, datasetName } = view;
const { loadDashboards, loadDatasets, loading } = view;
const { loadFailed, loadError, refreshKey, refreshSilent } = view;
const { refreshCards, selectDashboard, shareDashboard } = view;

// ---- 编辑态（草稿布局/拖拽/保存）＋ 未保存离开守卫 ----
const edit = useDashboardEditSession({ t, view });
const { cardLimitReached, editing, layout, rowRef } = edit;
const { moveCard, removeCard, saveLayout, saving, onToggleEdit } = edit;

/** 卡片图片导出（composable：句柄收集 + 单卡导出，控制页面体积） */
const { cardRefs, setCardRef, exportingCard, exportCardImage } =
  useCardImageExport(t);

/* ---- 自动刷新 / 实时推送 / 快照导出：共用「数据帧到达时刻」的取数节奏 ---- */
const live = useDashboardLive({ kiosk, route, view, edit, cardRefs });
const { autoRefreshSeconds, exportingSnapshot } = live;
const { exportDashboardSnapshot } = live;

/* ---- 卡片下钻与联动：点维度值开抽屉 + 反向过滤同盘其他卡片 ---- */
const cards = useDashboardCardActions({ view, edit });
const { drillVisible, drillCard, drillFilter, openDrill } = cards;
const { linkage, payloadFor, onCardPoint, onClearLinkage } = cards;

/* ---- 卡片弹窗（新建/编辑）与仪表盘新建/设置/删除/数据集跳转 ---- */
const actions = useDashboardToolbarActions({ t, router, view, edit });
const { openCardSettings, openCardDialog, canManageDatasets } = actions;
const { openCreateDashboard, openDashboardSettings, removeDashboard } = actions;
const { goDatasetPage } = actions;

/* ---- 首屏：并行拉清单与数据集目录 + 两个下拉的可访问名 ---- */
useDashboardBoot({ t, loadDashboards, loadDatasets });
</script>

<template>
  <div v-loading="loading">
    <!-- 与列表页内容区同宽：页面留白由 layout 的 main-content 统一提供，
         不再用 pr-[1%] 模拟 RePlusPage 搜索卡的 1% 右留白；
         根元素自带 layout 注入的 main-content（24px 外边距），不能再设百分比宽度（会溢出） -->
    <DashboardToolbar
      v-if="!kiosk"
      v-model:auto-refresh-seconds="autoRefreshSeconds"
      :can-edit="canEdit"
      :can-create="canCreate"
      :can-destroy="canDestroy"
      :current="current"
      :dashboards="dashboards"
      :editing="editing"
      :saving="saving"
      :exporting-snapshot="exportingSnapshot"
      :can-manage-datasets="canManageDatasets"
      @select="selectDashboard"
      @create="openCreateDashboard"
      @toggle-edit="onToggleEdit"
      @save="saveLayout"
      @remove="removeDashboard"
      @settings="openDashboardSettings"
      @export-snapshot="exportDashboardSnapshot"
      @share="shareDashboard"
      @refresh="refreshCards"
      @go-datasets="goDatasetPage"
    />

    <el-result
      v-if="loadFailed"
      icon="error"
      :title="t('dashboard.loadFailed')"
      :sub-title="loadError"
    >
      <template #extra>
        <el-button type="primary" @click="loadDashboards">
          {{ t("buttons.reload") }}
        </el-button>
      </template>
    </el-result>
    <ReEmpty
      v-else-if="!current"
      :description="t('dashboard.empty')"
      icon="ep/data-line"
    />
    <template v-else>
      <!-- 联动过滤提示条：当前联动来源卡与维度值，可一键清除回到全量 -->
      <div
        v-if="linkage && !editing"
        class="mb-3"
        data-testid="dashboard-linkage-bar"
      >
        <el-tag
          closable
          type="primary"
          size="large"
          :title="t('dashboard.linkageTip')"
          data-testid="dashboard-linkage-chip"
          @close="onClearLinkage"
        >
          {{
            t("dashboard.linkageActive", {
              name: linkage.sourceTitle,
              value: linkage.label
            })
          }}
        </el-tag>
      </div>
      <!-- 空布局（新建后未加卡）：给出可读空态，避免整页空白既无数据也无引导 -->
      <ReEmpty
        v-if="layout.length === 0"
        :description="t('dataScreen.paneNoCard')"
        icon="ep/data-line"
      />
      <el-row ref="rowRef" :gutter="12" data-testid="dashboard-cards">
        <!-- 栅格：窄屏最多两列（xs 全宽 / sm、md 半宽上限）；lg 起回到用户档位。
             EP 断点类为 min-width 语义，必须显式给 lg，否则大屏仍命中 md 的半宽值 -->
        <el-col
          v-for="card in layout"
          :key="card.id"
          :span="cardColSpan(card)"
          :xs="24"
          :sm="cardColSpanNarrow(card)"
          :md="cardColSpanNarrow(card)"
          :lg="cardColSpan(card)"
          class="mb-3"
        >
          <el-card
            shadow="never"
            class="app-card flex flex-col overflow-hidden"
            :data-card-id="card.id"
            :style="{ height: `${cardRenderHeight(card.height)}px` }"
            :body-style="{ flex: '1 1 0%', minHeight: '0' }"
          >
            <template #header>
              <div class="flex items-center gap-2">
                <!-- 拖拽手柄留在标题左侧（sortable 的 handle 选择器按卡片头定位） -->
                <span v-if="editing" class="drag-handle" aria-hidden="true" />
                <span class="truncate font-medium" :title="card.title">{{
                  card.title
                }}</span>
                <el-tag
                  size="small"
                  type="info"
                  class="card-dataset-tag ml-1"
                  :title="datasetName(card.dataset)"
                >
                  {{ datasetName(card.dataset) }}
                </el-tag>
                <div class="flex-1" />
                <CardHeaderActions
                  v-if="!kiosk"
                  :editing="editing"
                  :exporting="exportingCard === card.id"
                  @export-image="exportCardImage(card)"
                  @drill="openDrill(card, null)"
                  @move="direction => moveCard(card.id, direction)"
                  @settings="openCardSettings(card)"
                  @remove="removeCard(card.id)"
                />
              </div>
            </template>
            <ChartCard
              :key="card.id"
              :ref="setCardRef(card.id)"
              :card="card"
              :refresh-token="refreshKey"
              :refresh-silent="refreshSilent"
              :drillable="!editing && !kiosk"
              :linkage-filter="payloadFor(card)"
              @drill="point => onCardPoint(card, point)"
            />
          </el-card>
        </el-col>
      </el-row>
      <el-button
        v-if="editing"
        class="w-40!"
        :disabled="cardLimitReached"
        :title="
          cardLimitReached
            ? t('dashboard.cardLimitReached', {
                count: DASHBOARD_MAX_CARDS
              })
            : undefined
        "
        @click="openCardDialog"
      >
        {{ t("dashboard.addCard") }}
      </el-button>
    </template>

    <CardDrillDrawer
      v-model="drillVisible"
      :title="String(drillCard?.title ?? '')"
      :dataset="drillCard?.dataset ?? ''"
      :filter="drillFilter"
    />
  </div>
</template>

<style lang="scss" scoped>
/* 卡片头「数据集名」标签：el-tag--info 缺省文字色在浅灰底上对比度不足
   （axe color-contrast serious），正文灰加深一档（底色不变，视觉近似） */
.card-dataset-tag :deep(.el-tag__content) {
  color: var(--el-text-color-regular);
}

/* 卡片拖拽手柄：2×3 点阵（CSS 绘制，避免文本字符在不同字体下的宽度差异） */
.drag-handle {
  display: block;
  width: 10px;
  height: 16px;
  color: var(--el-text-color-placeholder);
  cursor: move;
  transition: color var(--duration-fast) var(--ease-standard);

  &::before {
    display: block;
    width: 4px;
    height: 4px;
    content: "";
    background: currentcolor;
    border-radius: 50%;
    box-shadow:
      0 6px 0 currentcolor,
      0 12px 0 currentcolor,
      6px 0 0 currentcolor,
      6px 6px 0 currentcolor,
      6px 12px 0 currentcolor;
  }

  &:hover {
    color: var(--el-color-primary);
  }
}
</style>
