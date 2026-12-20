<script lang="ts" setup>
import { computed } from "vue";
import {
  ReReadonlyTable,
  type ReadonlyColumn
} from "@/components/ReReadonlyTable";
import { useSystemModule } from "./utils/hook";
import { useDesignerGuard } from "@/hooks/useDesignerGuard";

defineOptions({
  name: "SystemModule" // 必须定义，用于菜单自动匹配组件
});

const {
  t,
  loading,
  loadError,
  saving,
  data,
  dirty,
  draftPreset,
  draftEnabled,
  moduleLevelKey,
  moduleLevelTagType,
  isModuleLocked,
  moduleLockedTipKey,
  signatureComparison,
  canApply,
  canReset,
  presets,
  rows,
  summary,
  baselineText,
  onPresetChange,
  onToggle,
  save,
  resetToBaseline,
  copyText,
  load
} = useSystemModule();

/** 裁剪草稿未保存时离开页面先确认（保存/恢复基线后 dirty 自动复位） */
useDesignerGuard({ dirty, namespace: "systemModule" });

/** 模块清单列：等级/状态/开关为复杂单元格，走具名插槽渲染 */
const moduleColumns = computed<ReadonlyColumn[]>(() => [
  { prop: "id", label: t("systemModule.moduleId"), minWidth: 180 },
  {
    prop: "label",
    label: t("systemModule.moduleName"),
    minWidth: 240,
    showOverflowTooltip: true
  },
  {
    label: t("systemModule.level"),
    width: 100,
    align: "center",
    slot: "level"
  },
  {
    label: t("systemModule.status"),
    width: 120,
    align: "center",
    slot: "status"
  },
  {
    label: t("systemModule.enableSwitch"),
    width: 110,
    align: "center",
    slot: "enableSwitch"
  },
  {
    label: t("systemModule.coverage"),
    width: 140,
    align: "center",
    slot: "coverage"
  },
  {
    label: t("systemModule.depends"),
    minWidth: 140,
    showOverflowTooltip: true,
    slot: "depends"
  },
  {
    prop: "note",
    label: t("systemModule.note"),
    minWidth: 260,
    showOverflowTooltip: true
  }
]);
</script>

<template>
  <div class="module-page">
    <el-card v-if="loadError" shadow="never" data-testid="module-load-error">
      <el-result
        icon="warning"
        :title="t('systemModule.loadFailed')"
        :sub-title="t('systemModule.loadFailedHint')"
      >
        <template #extra>
          <el-button type="primary" @click="load">
            {{ t("systemModule.retry") }}
          </el-button>
        </template>
      </el-result>
    </el-card>
    <template v-else>
      <el-alert
        v-if="signatureComparison.mismatch"
        class="mb-4"
        type="warning"
        :closable="false"
        show-icon
        :title="t('systemModule.signatureMismatch')"
        data-testid="module-signature-alert"
      >
        <div class="text-sm">
          {{
            t("systemModule.signatureMismatchDetail", {
              backend: signatureComparison.backendSignature,
              build: signatureComparison.buildSignature
            })
          }}
        </div>
        <div
          v-if="signatureComparison.missingInBuild.length"
          class="text-sm"
          data-testid="module-signature-missing"
        >
          {{
            t("systemModule.signatureMissingInBuild", {
              modules: signatureComparison.missingInBuild.join(", ")
            })
          }}
        </div>
        <div
          v-if="signatureComparison.extraInBuild.length"
          class="text-sm"
          data-testid="module-signature-extra"
        >
          {{
            t("systemModule.signatureExtraInBuild", {
              modules: signatureComparison.extraInBuild.join(", ")
            })
          }}
        </div>
      </el-alert>
      <el-card v-loading="loading" shadow="never" class="mb-6">
        <div class="flex flex-wrap items-center gap-4">
          <div class="text-base font-semibold">
            {{ t("systemModule.currentPreset") }}{{ t("labels.colon") }}
            <el-tag size="small" type="info" effect="dark">{{
              data?.preset
            }}</el-tag>
          </div>
          <div
            class="text-sm text-(--el-text-color-regular)"
            data-testid="module-summary"
          >
            {{ summary }}
          </div>
          <el-tag
            v-if="data?.override_active"
            size="small"
            type="warning"
            effect="plain"
          >
            {{ t("systemModule.overrideActive") }}
          </el-tag>
          <el-alert
            class="flex-1"
            type="info"
            :closable="false"
            show-icon
            :title="t('systemModule.restartTip')"
          />
        </div>
        <div
          class="mt-3 text-sm text-(--el-text-color-regular)"
          data-testid="module-baseline"
        >
          {{ t("systemModule.baseline") }}{{ t("labels.colon")
          }}{{ baselineText }}
        </div>
        <div
          v-if="data?.disabled.length"
          class="mt-3 text-sm text-(--el-text-color-regular)"
        >
          {{ t("systemModule.disabledModules") }}{{ t("labels.colon")
          }}{{ data.disabled.join(", ") }}
        </div>
        <el-alert
          v-if="data?.pending"
          class="mt-3"
          type="warning"
          :closable="false"
          show-icon
          :title="t('systemModule.pendingTitle')"
          data-testid="module-pending"
        >
          <div class="text-sm">{{ t("systemModule.pendingTip") }}</div>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <span class="text-sm"
              >{{ t("systemModule.desiredPreset")
              }}{{ t("labels.colon") }}</span
            >
            <el-tag size="small" type="info" effect="plain">{{
              data.desired.preset
            }}</el-tag>
            <template v-if="data.diff.preset_changed">
              <el-tag size="small" type="info" effect="plain">
                {{ t("systemModule.presetChanged") }}
              </el-tag>
            </template>
            <template v-if="data.diff.enable.length">
              <span class="text-sm"
                >{{ t("systemModule.diffEnable") }}{{ t("labels.colon") }}</span
              >
              <el-tag
                v-for="id in data.diff.enable"
                :key="`enable-${id}`"
                size="small"
                type="success"
                effect="plain"
              >
                {{ id }}
              </el-tag>
            </template>
            <template v-if="data.diff.disable.length">
              <span class="text-sm"
                >{{ t("systemModule.diffDisable")
                }}{{ t("labels.colon") }}</span
              >
              <el-tag
                v-for="id in data.diff.disable"
                :key="`disable-${id}`"
                size="small"
                type="danger"
                effect="plain"
              >
                {{ id }}
              </el-tag>
            </template>
          </div>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            <span class="text-sm"
              >{{ t("systemModule.restartCommand")
              }}{{ t("labels.colon") }}</span
            >
            <el-tag
              size="small"
              type="info"
              effect="plain"
              data-testid="module-restart-command"
            >
              {{ data.restart_command }}
            </el-tag>
            <el-button
              type="primary"
              plain
              size="small"
              data-testid="module-copy-command"
              @click="copyText(data.restart_command)"
            >
              {{ t("systemModule.copyCommand") }}
            </el-button>
          </div>
        </el-alert>
      </el-card>

      <el-card shadow="never" class="mb-6">
        <template #header>
          <div class="flex-bc">
            <span>{{ t("systemModule.editTitle") }}</span>
            <div class="flex items-center gap-2">
              <el-button
                v-if="canReset"
                :disabled="saving || !data?.override_active"
                data-testid="module-reset"
                @click="resetToBaseline"
              >
                {{ t("systemModule.reset") }}
              </el-button>
              <el-button
                v-if="canApply"
                type="primary"
                :loading="saving"
                data-testid="module-save"
                @click="save"
              >
                {{ t("systemModule.save") }}
              </el-button>
            </div>
          </div>
        </template>
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <span class="text-sm text-(--el-text-color-regular)"
            >{{ t("systemModule.selectPreset") }}{{ t("labels.colon") }}</span
          >
          <el-radio-group
            :model-value="draftPreset"
            :disabled="!canApply"
            data-testid="module-preset"
            @change="onPresetChange"
          >
            <el-radio-button
              v-for="preset in presets"
              :key="preset.value"
              :value="preset.value"
            >
              {{ preset.label }}
            </el-radio-button>
          </el-radio-group>
          <span class="text-xs text-(--el-text-color-secondary)">{{
            canApply
              ? t("systemModule.editTip")
              : t("systemModule.applyRequired")
          }}</span>
        </div>
        <ReReadonlyTable
          :columns="moduleColumns"
          :rows="rows"
          row-key="id"
          data-testid="module-table"
        >
          <template #level="{ row }">
            <el-tag size="small" :type="moduleLevelTagType(row.level)">
              {{ t(`systemModule.${moduleLevelKey(row.level)}`) }}
            </el-tag>
          </template>
          <template #status="{ row }">
            <el-tag
              v-if="row.package_disabled"
              size="small"
              type="warning"
              effect="plain"
              data-testid="module-package-disabled-tag"
            >
              {{ t("systemModule.packageDisabled") }}
            </el-tag>
            <el-tag
              v-else
              size="small"
              :type="row.enabled ? 'success' : 'danger'"
            >
              {{
                row.enabled
                  ? t("systemModule.enabled")
                  : t("systemModule.disabled")
              }}
            </el-tag>
          </template>
          <template #enableSwitch="{ row }">
            <el-tooltip
              :disabled="!isModuleLocked(row)"
              :content="
                moduleLockedTipKey(row)
                  ? t(`systemModule.${moduleLockedTipKey(row)}`)
                  : ''
              "
            >
              <el-switch
                :model-value="draftEnabled.has(row.id)"
                :disabled="isModuleLocked(row) || !canApply"
                :aria-label="`${row.label} ${t('systemModule.enableSwitch')}`"
                @change="value => onToggle(row.id, value)"
              />
            </el-tooltip>
          </template>
          <template #coverage="{ row }">
            {{
              t("systemModule.coverageValue", {
                menus: row.menus,
                routes: row.routes
              })
            }}
          </template>
          <template #depends="{ row }">
            {{ row.depends.length ? row.depends.join(", ") : "-" }}
          </template>
        </ReReadonlyTable>
      </el-card>

      <el-card shadow="never">
        <template #header>
          <div class="flex-bc">
            <span>{{ t("systemModule.configSnippet") }}</span>
            <el-button
              type="primary"
              plain
              size="small"
              data-testid="module-copy"
              :disabled="!data?.config_snippet"
              @click="copyText(data?.config_snippet ?? '')"
            >
              {{ t("systemModule.copy") }}
            </el-button>
          </div>
        </template>
        <el-input
          :model-value="data?.config_snippet"
          type="textarea"
          :rows="4"
          readonly
          data-testid="module-snippet"
          :aria-label="t('systemModule.configSnippet')"
        />
        <div class="mt-2 text-xs text-(--el-text-color-secondary)">
          {{ t("systemModule.docsTip") }} {{ data?.docs }}
        </div>
      </el-card>
    </template>
  </div>
</template>

<style lang="scss" scoped>
.module-page {
  :deep(.el-card__body) {
    padding: var(--space-4);
  }
}
</style>
