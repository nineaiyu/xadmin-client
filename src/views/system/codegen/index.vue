<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import { computed, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { MagicStick } from "@element-plus/icons-vue";
import { formatList } from "@/utils/listFormat";
import { message } from "@/utils/message";
import { hasAuth } from "@/router/utils";
import { useDesignerGuard } from "@/hooks/useDesignerGuard";
import RePage from "@/components/RePage";
import type {
  CodegenArtifact,
  CodegenFieldOverride,
  CodegenModelPlan,
  CodegenPayload
} from "@/api/system/codegen";
import {
  buildBatchPayload,
  buildPayload,
  defaultFormState,
  type CodegenFormState
} from "./utils/payload";
import { useCodegenPlans } from "./utils/useCodegenPlans";
import { useCodegenPlanLoader } from "./utils/useCodegenPlanLoader";
import { useCodegenPreview } from "./utils/useCodegenPreview";
import { useCodegenDownload } from "./utils/useCodegenDownload";
import { useCodegenModels } from "./utils/useCodegenModels";
import { useCodegenAutoPreview } from "./utils/useCodegenAutoPreview";
import BaseConfig from "./components/BaseConfig.vue";
import CodegenBatchPicker from "./components/CodegenBatchPicker.vue";
import OptionSwitches from "./components/OptionSwitches.vue";
import FieldConfigTable from "./components/FieldConfigTable.vue";
import AiDraftDialog from "./components/AiDraftDialog.vue";
import CodegenActionBar from "./components/CodegenActionBar.vue";
import CodegenPreviewPanel from "./components/CodegenPreviewPanel.vue";
import SavedPlans from "./components/SavedPlans.vue";
import CodegenLoadError from "./components/CodegenLoadError.vue";
import PluginRuntimePanel from "./components/PluginRuntimePanel.vue";
import ExtensionAdminPanel from "./components/ExtensionAdminPanel.vue";

defineOptions({ name: "SystemCodeGen" });

const { t, locale } = useI18n();

type Mode = "single" | "batch";

const mode = ref<Mode>("single");
const batchModels = ref<string[]>([]);

/** 全量表单状态（生成方案的序列化单元） */
const state = reactive<CodegenFormState>(defaultFormState());
/**
 * 子组件 v-model 的写入目标。
 *
 * 不能把 v-model 直接绑到 reactive 根对象：编译器需要为绑定生成赋值语句，
 * 只能把 `const state` 降级成 `let` 并给出告警。子级本就是共享同一份对象、
 * 只做嵌套字段变更，这里用可写计算属性承接潜在的整体回吐（合并回 state），
 * 绑定保持可赋值形态。
 */
const stateModel = computed<CodegenFormState>({
  get: () => state,
  set: value => Object.assign(state, value)
});
const planData = ref<CodegenModelPlan | null>(null);
const planLoading = ref(false);
/** 载入保存方案时暂存其字段配置：等新模型计划返回后再回填（避免被默认重建覆盖） */
const pendingPlanState = ref<CodegenFormState | null>(null);

const fieldTableRef = ref<InstanceType<typeof FieldConfigTable>>();
const aiDraftRef = ref<InstanceType<typeof AiDraftDialog>>();
const pluginRuntimeRef = ref<InstanceType<typeof PluginRuntimePanel>>();
const extensionAdminRef = ref<InstanceType<typeof ExtensionAdminPanel>>();
const canListPlugins = hasAuth("list:SystemCodeGen");
const canListExtensions = hasAuth("list:ExtensionAdmin");
const canAiDraft = computed(
  () => Boolean(state.model) && hasAuth("aiDraft:SystemCodeGen")
);

/**
 * 采纳 AI 草案：合并进字段配置（人审后的最后一步）。采纳项按草案顺序居前
 * （pk 恒首），未触及字段保持原序殿后——与 apply_field_overrides 的顺序语义一致。
 */
function applyAiDraft(overrides: CodegenFieldOverride[]) {
  const planNames = new Set(
    (planData.value?.fields ?? []).map(row => row.name)
  );
  const unknown = overrides
    .filter(row => planNames.size > 0 && !planNames.has(row.name))
    .map(row => row.name);
  if (unknown.length) {
    message(
      t("codegen.aiDraftUnknownFields", {
        names: formatList(unknown, locale.value)
      }),
      {
        type: "warning"
      }
    );
  }
  const draftNames = new Set(overrides.map(row => row.name));
  const byName = new Map(state.fields.map(row => [row.name, row]));
  const adopted = overrides.map(draft => ({
    ...(byName.get(draft.name) ?? { name: draft.name }),
    ...draft
  }));
  const pkRow = state.fields.find(row => row.name === "pk");
  const untouched = state.fields.filter(
    row => !draftNames.has(row.name) && row.name !== "pk"
  );
  state.fields = [...(pkRow ? [pkRow] : []), ...adopted, ...untouched];
}

const planError = ref("");
const artifacts = ref<CodegenArtifact[]>([]);

const canPreview = computed(
  () => Boolean(state.model) && hasAuth("preview:SystemCodeGen")
);
// 模型清单与字段计划各有独立权限点：缺失时给出明确说明，而不是空下拉/空表
const canLoadModels = hasAuth("models:SystemCodeGen");
const canLoadFields = hasAuth("modelFields:SystemCodeGen");
const canListPlans = hasAuth("list:CodegenPlan");
const canCreatePlan = hasAuth("create:CodegenPlan");
const canUpdatePlan = hasAuth("partialUpdate:CodegenPlan");
const canRemovePlan = hasAuth("destroy:CodegenPlan");
const payloadSignature = computed(() => JSON.stringify(buildSinglePayload()));
/** 当前模型计划装配完成时的载荷快照：与实时载荷比较判定草稿是否改动 */
const baselineSignature = ref("");

const { models, modelsLoading, modelsError, loadModels } = useCodegenModels({
  t,
  canLoadModels
});

const {
  previewLoading,
  previewError,
  hasPreviewed,
  runPreview,
  handlePreview,
  invalidatePreview
} = useCodegenPreview({
  t,
  buildPayload: () => buildSinglePayload(),
  isReady: () => Boolean(state.model),
  artifacts
});
const { loadPlan: loadModelPlan } = useCodegenPlanLoader({
  t,
  state,
  planData,
  planLoading,
  planError,
  artifacts,
  hasPreviewed,
  pendingPlanState,
  baselineSignature,
  payloadSignature,
  canLoadFields,
  fieldTableRef
});
/** 切模型 / 载入方案：先作废在途预览，旧产物与错误条不得留到新模型 */
const loadPlan = (label: string) => {
  invalidatePreview();
  return loadModelPlan(label);
};
const canDownload = computed(() =>
  mode.value === "batch" ? batchModels.value.length > 0 : Boolean(state.model)
);
const selectedLabel = computed(
  () => models.value.find(item => item.label === state.model) ?? null
);

const {
  savedPlans,
  refreshPlans,
  onSavePlan,
  onLoadPlan,
  onUpdatePlan,
  onRemovePlan,
  onImportPlans
} = useCodegenPlans({
  t,
  state,
  pendingPlanState,
  planError,
  loadPlan
});

function buildSinglePayload(): CodegenPayload {
  return buildPayload(state);
}

/** 实时预览：载荷签名变化 → 600ms 防抖静默刷新（模型切换由 loadPlan 清场，不触发） */
const { autoPreview } = useCodegenAutoPreview({
  mode,
  payloadSignature,
  hasPreviewed,
  runPreview
});
const dirty = computed(
  () =>
    Boolean(state.model) && payloadSignature.value !== baselineSignature.value
);
useDesignerGuard({ dirty, namespace: "codegen" });

const { downloadLoading, downloadError, handleDownload } = useCodegenDownload({
  t,
  mode,
  batchModels,
  state,
  payloadSignature,
  baselineSignature,
  buildSinglePayload,
  buildBatchPayload: () => buildBatchPayload(batchModels.value, state)
});

onMounted(() => {
  loadModels();
  if (canListPlans) void refreshPlans();
});
</script>

<template>
  <RePage>
    <el-card shadow="never">
      <template #header>
        <div class="flex-bc gap-2 flex-wrap">
          <span class="font-medium">{{ t("menus.codeGenerator") }}</span>
          <div class="flex items-center gap-2 flex-wrap">
            <el-radio-group v-model="mode" size="small">
              <el-radio-button value="single">
                {{ t("codegen.modeSingle") }}
              </el-radio-button>
              <el-radio-button value="batch">
                {{ t("codegen.modeBatch") }}
              </el-radio-button>
            </el-radio-group>
            <el-button
              v-if="canListPlugins"
              size="small"
              data-testid="codegen-plugin-open"
              @click="pluginRuntimeRef?.open()"
            >
              {{ t("codegen.pluginTitle") }}
            </el-button>
            <el-button
              v-if="canListExtensions"
              size="small"
              data-testid="codegen-extension-open"
              @click="extensionAdminRef?.open()"
            >
              {{ t("codegen.extensionTitle") }}
            </el-button>
            <SavedPlans
              v-if="canListPlans"
              :plans="savedPlans"
              :can-create="canCreatePlan"
              :can-update="canUpdatePlan"
              :can-remove="canRemovePlan"
              @save="onSavePlan"
              @load="onLoadPlan"
              @remove="onRemovePlan"
              @update="onUpdatePlan"
              @import-plans="onImportPlans"
            />
          </div>
        </div>
      </template>
      <el-row :gutter="16">
        <!-- 左：模型与配置 -->
        <el-col :xs="24" :md="10">
          <el-alert
            v-if="!canLoadModels"
            :title="t('codegen.modelsDenied')"
            type="warning"
            :closable="false"
            show-icon
            class="mb-2!"
          />
          <el-alert
            v-else-if="!canLoadFields"
            :title="t('codegen.fieldsDenied')"
            type="warning"
            :closable="false"
            show-icon
            class="mb-2!"
          />
          <CodegenLoadError
            v-if="modelsError"
            :title="t('codegen.modelsLoadFailed')"
            :detail="modelsError"
            @retry="loadModels"
          />
          <BaseConfig
            v-if="mode === 'single'"
            v-model="stateModel"
            :models="models"
            :models-loading="modelsLoading"
            :plan-loading="planLoading"
            @model-change="loadPlan"
          />
          <CodegenBatchPicker
            v-else
            v-model="batchModels"
            :models="models"
            :models-loading="modelsLoading"
          />
          <OptionSwitches v-model="stateModel" />
          <template v-if="mode === 'single'">
            <div class="flex-bc gap-2">
              <el-divider content-position="left" class="flex-1 my-2!">
                {{ t("codegen.fieldConfig") }}
              </el-divider>
              <el-tooltip
                v-if="hasAuth('aiDraft:SystemCodeGen')"
                :content="state.model ? '' : t('codegen.aiDraftNeedModel')"
                placement="top"
              >
                <span>
                  <el-button
                    size="small"
                    :icon="MagicStick"
                    :disabled="!canAiDraft"
                    data-testid="ai-draft-open"
                    @click="aiDraftRef?.open()"
                  >
                    {{ t("codegen.aiDraft") }}
                  </el-button>
                </span>
              </el-tooltip>
            </div>
            <CodegenLoadError
              v-if="planError"
              :title="t('codegen.planLoadFailed')"
              :detail="planError"
              @retry="loadPlan(state.model)"
            />
            <FieldConfigTable
              v-show="planData"
              ref="fieldTableRef"
              v-model="state.fields"
              :plan="planData"
              :dict-types="planData?.dict_types ?? []"
            />
            <ReEmpty
              v-if="!planData && !planLoading"
              :description="t('codegen.planEmpty')"
              :image-size="60"
            />
          </template>
          <CodegenActionBar
            v-model:auto-preview="autoPreview"
            :mode="mode"
            :preview-loading="previewLoading"
            :download-loading="downloadLoading"
            :can-preview="canPreview"
            :can-download="canDownload"
            :download-error="downloadError"
            @preview="handlePreview"
            @download="handleDownload"
          />
        </el-col>
        <!-- 右：产物预览（flex 纵列：候选/错误条自然高，预览区吃满剩余空间——
             产物预览高度由左列表单列决定，不再按视口推算） -->
        <el-col :xs="24" :md="14" class="flex flex-col">
          <CodegenPreviewPanel
            :mode="mode"
            :selected="selectedLabel"
            :artifacts="artifacts"
            :preview-loading="previewLoading"
            :preview-error="previewError"
            @retry="runPreview"
          />
        </el-col>
      </el-row>
      <AiDraftDialog
        v-if="mode === 'single'"
        ref="aiDraftRef"
        :model="state.model"
        @apply="applyAiDraft"
      />
      <PluginRuntimePanel ref="pluginRuntimeRef" />
      <ExtensionAdminPanel ref="extensionAdminRef" />
    </el-card>
  </RePage>
</template>
