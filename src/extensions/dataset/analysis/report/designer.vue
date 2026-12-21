<script lang="ts" setup>
import { useI18n } from "vue-i18n";
import ReEmpty from "@/components/ReEmpty";
import { VersionHistoryDialog } from "@/components/VersionHistoryDialog";
import { ChartCardAsync as ChartCard } from "@/extensions/dataset/dashboard/components/ChartCardAsync";
import ReportDesignSidebar from "./components/ReportDesignSidebar.vue";
import ReportTablePreview from "./components/ReportTablePreview.vue";
import ReportComponentForm from "./components/ReportComponentForm.vue";
import { useReportDesigner } from "./utils/useReportDesigner";
import { useReportDesignerCards } from "./utils/useReportDesignerCards";
import { useReportVersions } from "./utils/useReportVersions";

defineOptions({ name: "DataReportDesigner" });

/**
 * 报表设计器：数据集列 → 明细表 + 聚合组件 + 模板。
 *
 * - 左侧：模板预设（明细表 / 分组统计 / 趋势看板 / 指标汇总）+ 明细列勾选
 *   （含全选 / 清空）+ 行数上限 + 组件库；
 * - 中间：明细表实时预览（复用数据集执行接口，按字段权限裁剪）+ 组件网格；
 * - 右侧：选中组件的属性（标题 / 宽度 / 排序 / 复制 / 分组 / 指标 / 数值字段 /
 *   时间粒度 / 删除）。
 *
 * 图表组件复用一期 `ChartCard`（组件与看板卡片字段同源），故不重复实现渲染与取数。
 * 「立即运行」按**已保存**的设计投递执行，有未保存改动时先提示保存。
 * 只读态（非创建者记录）：编辑面板隐藏、保存/运行禁用（写权威在后端，此处为 UX 守卫）。
 *
 * 分域实现：设计态状态与页面动作见 utils/useReportDesigner，明细表 / 组件卡句柄与
 * 刷新见 utils/useReportDesignerCards，历史版本见 utils/useReportVersions；本文件只做接线。
 */
const { t } = useI18n();

const {
  canRun,
  report,
  dataset,
  datasetMissing,
  design,
  selectedId,
  preview,
  saving,
  dirty,
  loading,
  readonly,
  disabledTitle,
  columns,
  tableLimit,
  selected,
  back,
  components,
  applyTemplate,
  onColumnsChange,
  onLimitChange,
  addComponent,
  updateComponent,
  removeComponent,
  moveComponentBy,
  duplicateComponentById,
  save,
  running,
  runNow
} = useReportDesigner();

const { tableRef, setCardRef, refreshData, componentTitle, componentCard } =
  useReportDesignerCards({ dataset, components });

const { versionsVisible, loadVersions, onRollback } = useReportVersions({
  t,
  report,
  dataset,
  design,
  saving,
  dirty,
  readonly,
  datasetMissing,
  refresh: refreshData
});
</script>

<template>
  <div v-loading="loading" class="designer-root">
    <header class="designer-header">
      <span class="designer-title">
        {{ t("dataReport.designer") }}
        <span class="designer-subtitle">· {{ report?.name }}</span>
      </span>
      <el-tag v-if="dirty" size="small" type="warning" effect="dark">
        {{ t("dataReport.unsaved") }}
      </el-tag>
      <el-tag
        v-if="readonly"
        size="small"
        type="info"
        effect="plain"
        data-testid="designer-readonly"
      >
        {{ t("dataReport.readonlyHint") }}
      </el-tag>
      <div class="flex-1" />
      <el-button
        size="small"
        data-testid="designer-refresh"
        @click="refreshData"
      >
        {{ t("dataReport.refreshData") }}
      </el-button>
      <el-button
        size="small"
        data-testid="designer-preview"
        @click="preview = !preview"
      >
        {{ preview ? t("dataReport.editMode") : t("dataReport.preview") }}
      </el-button>
      <el-button
        v-if="!readonly"
        size="small"
        data-testid="designer-versions"
        @click="versionsVisible = true"
      >
        {{ t("dataReport.versionHistory") }}
      </el-button>
      <el-button size="small" @click="back">
        {{ t("dataReport.backToList") }}
      </el-button>
      <el-button
        v-if="canRun"
        size="small"
        :loading="running"
        :disabled="readonly || datasetMissing"
        :title="disabledTitle"
        data-testid="designer-run"
        @click="runNow"
      >
        {{ t("dataReport.run") }}
      </el-button>
      <el-button
        type="primary"
        size="small"
        :loading="saving"
        :disabled="readonly || datasetMissing"
        :title="disabledTitle"
        data-testid="designer-save"
        @click="save"
      >
        {{ t("dataReport.save") }}
      </el-button>
    </header>

    <div class="designer-body">
      <ReportDesignSidebar
        v-if="!preview && !readonly && !datasetMissing"
        :dataset="dataset"
        :columns="columns"
        :table-limit="tableLimit"
        @apply-template="applyTemplate"
        @columns-change="onColumnsChange"
        @limit-change="onLimitChange"
        @add-component="addComponent"
      />

      <main class="designer-canvas" data-testid="designer-canvas">
        <!-- 数据集不可见/已删除：显式空态，组件卡不再以空数据集取数 -->
        <ReEmpty
          v-if="datasetMissing"
          data-testid="designer-dataset-missing"
          :description="t('dataReport.datasetUnavailable')"
          :image-size="72"
        />
        <template v-else>
          <ReportTablePreview
            ref="tableRef"
            :dataset-pk="dataset?.pk ?? ''"
            :columns="columns"
            :limit="tableLimit"
          />

          <div v-if="components.length" class="designer-components">
            <section
              v-for="component in components"
              :key="component.id"
              class="designer-component"
              :class="{
                'is-wide': (component.span ?? 12) === 12,
                'is-selected': component.id === selectedId
              }"
              :data-component-id="component.id"
              :data-component-type="component.type"
              @click="!preview && (selectedId = component.id)"
            >
              <div class="designer-component__title">
                {{ componentTitle(component) }}
                <el-tag v-if="preview === false" size="small" effect="plain">
                  {{ component.group_by || t("dataReport.metricOnly") }}
                </el-tag>
              </div>
              <div class="designer-component__body">
                <ChartCard
                  :ref="setCardRef(component.id)"
                  :card="componentCard(component)"
                />
              </div>
            </section>
          </div>
          <ReEmpty
            v-else
            :description="t('dataReport.noComponent')"
            :image-size="72"
          />
        </template>
      </main>

      <aside v-if="!preview && !readonly" class="designer-inspector">
        <ReportComponentForm
          v-if="selected"
          :component="selected"
          :dataset="dataset"
          :first="components[0]?.id === selected.id"
          :last="components[components.length - 1]?.id === selected.id"
          @update="updateComponent"
          @remove="removeComponent"
          @move-up="moveComponentBy(selected.id, -1)"
          @move-down="moveComponentBy(selected.id, 1)"
          @duplicate="duplicateComponentById(selected.id)"
        />
        <span v-else class="designer-inspector__hint">
          {{ t("dataReport.noComponentSelection") }}
        </span>
      </aside>
    </div>

    <VersionHistoryDialog
      v-model="versionsVisible"
      :title="t('dataReport.versionHistory')"
      :load="loadVersions"
      @rollback="onRollback"
    />
  </div>
</template>

<style lang="scss" scoped src="./designer.scss"></style>
