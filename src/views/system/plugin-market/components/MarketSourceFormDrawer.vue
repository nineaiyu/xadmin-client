<script lang="ts" setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import OverlayDrawer from "@/components/overlay/OverlayDrawer.vue";
import { drawerSize } from "@/components/overlay/size";
import { message } from "@/utils/message";
import { pluginMarketApi } from "@/api/system/pluginMarket";
import type {
  MarketSourceItem,
  PluginMarketProblem
} from "@/api/system/pluginMarket";
import {
  emptySourceForm,
  invokeMarket,
  serializeOfficialToggle,
  serializeSourceForm,
  sourceToForm,
  validateSourceForm,
  type MarketFailure,
  type MarketSourceErrorCode,
  type MarketSourceErrors,
  type MarketSourceFormState
} from "../utils/market";

/** 插件源新建 / 编辑抽屉：index / github 字段切换、全量校验、官方源只读 */
defineOptions({ name: "MarketSourceFormDrawer" });

const props = withDefaults(
  defineProps<{
    source?: MarketSourceItem | null;
    canTest?: boolean;
  }>(),
  { source: null, canTest: false }
);

const visible = defineModel<boolean>({ default: false });
const emit = defineEmits<{
  saved: [];
}>();

const { t } = useI18n();

const form = reactive<MarketSourceFormState>(emptySourceForm());
const errors = ref<MarketSourceErrors>({});
const failure = ref<MarketFailure | null>(null);
const saving = ref(false);
const testing = ref(false);
const testState = ref<{
  ok: boolean;
  detail: string;
  problems: PluginMarketProblem[];
} | null>(null);
let disposed = false;

const isOfficial = computed(() => Boolean(props.source?.is_system));
const isIndex = computed(() => form.sourceType === "index");
const title = computed(() =>
  props.source
    ? t("pluginMarket.sourceEditTitle")
    : t("pluginMarket.sourceCreateTitle")
);

function resetState() {
  Object.assign(form, sourceToForm(props.source));
  errors.value = {};
  failure.value = null;
  testState.value = null;
}

function errorText(code?: MarketSourceErrorCode): string {
  if (code === "required") return t("pluginMarket.sourceErrorRequired");
  if (code === "urlInvalid") return t("pluginMarket.sourceErrorUrlInvalid");
  if (code === "repoInvalid") return t("pluginMarket.sourceErrorRepoInvalid");
  if (code === "patternInvalid") {
    return t("pluginMarket.sourceErrorPatternInvalid");
  }
  if (code === "maxReleasesInvalid") {
    return t("pluginMarket.sourceErrorMaxReleasesInvalid");
  }
  if (code === "hostsInvalid") {
    return t("pluginMarket.sourceErrorHostsInvalid");
  }
  if (code === "priorityInvalid") {
    return t("pluginMarket.sourceErrorPriorityInvalid");
  }
  return "";
}

async function onSave() {
  if (saving.value || testing.value) return;
  failure.value = null;
  const source = props.source;
  const official = Boolean(source?.is_system);
  if (!official) {
    errors.value = validateSourceForm(form);
    if (Object.keys(errors.value).length > 0) {
      message(t("pluginMarket.sourceFormInvalid"), { type: "warning" });
      return;
    }
  }
  saving.value = true;
  const payload = official
    ? serializeOfficialToggle(form.enabled)
    : serializeSourceForm(form);
  const outcome = source
    ? await invokeMarket(
        () => pluginMarketApi.updateSource(source.id, payload),
        t("pluginMarket.sourceSaveFailed")
      )
    : await invokeMarket(
        () => pluginMarketApi.createSource(payload),
        t("pluginMarket.sourceSaveFailed")
      );
  if (disposed) return;
  saving.value = false;
  if (!outcome.ok) {
    failure.value = { detail: outcome.detail, problems: outcome.problems };
    message(outcome.detail, { type: "error" });
    return;
  }
  message(t("pluginMarket.sourceSaveOk"), { type: "success" });
  emit("saved");
  visible.value = false;
}

async function onTest() {
  if (!props.source || testing.value || saving.value) return;
  const source = props.source;
  testing.value = true;
  testState.value = null;
  failure.value = null;
  const outcome = await invokeMarket(
    () => pluginMarketApi.testSource(source.id),
    t("pluginMarket.sourceTestFailed")
  );
  if (disposed) return;
  testing.value = false;
  if (!outcome.ok) {
    testState.value = {
      ok: false,
      detail: outcome.detail,
      problems: outcome.problems
    };
    message(outcome.detail, { type: "error" });
    return;
  }
  const detail = t("pluginMarket.sourceTestOk", {
    count: outcome.data.entries ?? 0
  });
  testState.value = { ok: true, detail, problems: [] };
  message(detail, { type: "success" });
}

function onCancel() {
  if (saving.value || testing.value) return;
  visible.value = false;
}

watch(
  () => [visible.value, props.source?.id ?? 0] as const,
  () => {
    if (visible.value) resetState();
  },
  { immediate: true }
);

onBeforeUnmount(() => {
  disposed = true;
  saving.value = false;
  testing.value = false;
});
</script>

<template>
  <OverlayDrawer
    v-model="visible"
    :title="title"
    :size="drawerSize('md')"
    data-testid="market-source-form-drawer"
  >
    <!-- @form-exempt: 插件源表单按 index / github 切换字段且官方源只读，无后端模型元数据 -->
    <div class="flex flex-col gap-3" data-testid="market-source-form">
      <el-alert
        v-if="isOfficial"
        type="info"
        :closable="false"
        show-icon
        :title="t('pluginMarket.sourceOfficialReadonly')"
        data-testid="market-source-official"
      />
      <el-alert
        v-if="!source && canTest"
        type="info"
        :closable="false"
        :title="t('pluginMarket.sourceTestAfterSave')"
        data-testid="market-source-test-hint"
      />

      <el-form label-position="top">
        <el-form-item :label="t('pluginMarket.sourceName')" required>
          <el-input
            v-model="form.name"
            :placeholder="t('pluginMarket.sourceNamePlaceholder')"
            :disabled="isOfficial"
            maxlength="80"
            data-testid="market-source-name"
          />
          <div
            v-if="errors.name"
            class="text-xs text-danger"
            data-testid="market-source-name-error"
          >
            {{ errorText(errors.name) }}
          </div>
        </el-form-item>

        <el-form-item :label="t('pluginMarket.sourceTypeLabel')" required>
          <el-radio-group
            v-model="form.sourceType"
            :disabled="isOfficial"
            data-testid="market-source-type"
          >
            <el-radio-button value="index">
              {{ t("pluginMarket.sourceTypeIndex") }}
            </el-radio-button>
            <el-radio-button value="github">
              {{ t("pluginMarket.sourceTypeGithub") }}
            </el-radio-button>
          </el-radio-group>
        </el-form-item>

        <template v-if="isIndex">
          <el-form-item :label="t('pluginMarket.sourceUrl')" required>
            <el-input
              v-model="form.url"
              :placeholder="t('pluginMarket.sourceUrlPlaceholder')"
              :disabled="isOfficial"
              data-testid="market-source-url"
            />
            <div
              v-if="errors.url"
              class="text-xs text-danger"
              data-testid="market-source-url-error"
            >
              {{ errorText(errors.url) }}
            </div>
          </el-form-item>
          <el-form-item>
            <el-checkbox
              v-model="form.allowPrivateNetwork"
              :disabled="isOfficial"
              data-testid="market-source-private-network"
            >
              {{ t("pluginMarket.sourceAllowPrivateNetwork") }}
            </el-checkbox>
            <el-alert
              v-if="form.allowPrivateNetwork"
              class="mt-2"
              type="warning"
              :closable="false"
              show-icon
              :title="t('pluginMarket.sourceAllowPrivateNetworkWarn')"
              data-testid="market-source-private-network-warn"
            />
          </el-form-item>
          <el-form-item :label="t('pluginMarket.sourceAllowedHosts')">
            <el-input
              v-model="form.allowedHosts"
              type="textarea"
              :rows="2"
              :placeholder="t('pluginMarket.sourceAllowedHostsPlaceholder')"
              :disabled="isOfficial"
              data-testid="market-source-allowed-hosts"
            />
            <div
              v-if="errors.allowedHosts"
              class="text-xs text-danger"
              data-testid="market-source-hosts-error"
            >
              {{ errorText(errors.allowedHosts) }}
            </div>
          </el-form-item>
        </template>

        <template v-else>
          <el-form-item :label="t('pluginMarket.sourceRepo')" required>
            <el-input
              v-model="form.repo"
              :placeholder="t('pluginMarket.sourceRepoPlaceholder')"
              :disabled="isOfficial"
              data-testid="market-source-repo"
            />
            <div
              v-if="errors.repo"
              class="text-xs text-danger"
              data-testid="market-source-repo-error"
            >
              {{ errorText(errors.repo) }}
            </div>
          </el-form-item>
          <el-form-item :label="t('pluginMarket.sourceAssetPattern')" required>
            <el-input
              v-model="form.assetPattern"
              :placeholder="t('pluginMarket.sourceAssetPatternPlaceholder')"
              :disabled="isOfficial"
              data-testid="market-source-asset-pattern"
            />
            <div
              v-if="errors.assetPattern"
              class="text-xs text-danger"
              data-testid="market-source-pattern-error"
            >
              {{ errorText(errors.assetPattern) }}
            </div>
          </el-form-item>
          <el-form-item>
            <el-checkbox
              v-model="form.includePrereleases"
              :disabled="isOfficial"
              data-testid="market-source-prereleases"
            >
              {{ t("pluginMarket.sourceIncludePrereleases") }}
            </el-checkbox>
          </el-form-item>
          <el-form-item :label="t('pluginMarket.sourceMaxReleases')">
            <el-input-number
              v-model="form.maxReleases"
              :min="1"
              :max="50"
              :disabled="isOfficial"
              data-testid="market-source-max-releases"
            />
            <div
              v-if="errors.maxReleases"
              class="text-xs text-danger"
              data-testid="market-source-max-releases-error"
            >
              {{ errorText(errors.maxReleases) }}
            </div>
          </el-form-item>
        </template>

        <el-form-item :label="t('pluginMarket.sourceTokenKey')">
          <el-input
            v-model="form.tokenSettingKey"
            :placeholder="t('pluginMarket.sourceTokenKeyPlaceholder')"
            :disabled="isOfficial"
            data-testid="market-source-token-key"
          />
          <span
            v-if="source"
            class="text-xs text-fg-muted"
            data-testid="market-source-token-state"
          >
            {{
              source.token_configured
                ? t("pluginMarket.sourceTokenConfigured")
                : t("pluginMarket.sourceTokenMissing")
            }}
          </span>
        </el-form-item>

        <el-form-item>
          <el-checkbox
            v-model="form.enabled"
            data-testid="market-source-enabled"
          >
            {{ t("pluginMarket.sourceEnabled") }}
          </el-checkbox>
        </el-form-item>

        <el-form-item :label="t('pluginMarket.sourcePriority')">
          <el-input-number
            v-model="form.priority"
            :min="0"
            :max="9999"
            :disabled="isOfficial"
            data-testid="market-source-priority"
          />
          <div
            v-if="errors.priority"
            class="text-xs text-danger"
            data-testid="market-source-priority-error"
          >
            {{ errorText(errors.priority) }}
          </div>
        </el-form-item>
      </el-form>

      <el-alert
        v-if="testState"
        :type="testState.ok ? 'success' : 'error'"
        :closable="false"
        show-icon
        :title="testState.detail"
        data-testid="market-source-test-result"
      >
        <div
          v-for="(item, index) in testState.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>

      <el-alert
        v-if="failure"
        type="error"
        :closable="false"
        show-icon
        :title="failure.detail"
        data-testid="market-source-form-failure"
      >
        <div
          v-for="(item, index) in failure.problems"
          :key="index"
          class="text-xs/5 break-all"
        >
          {{ item.code }} {{ item.message }}
        </div>
      </el-alert>
    </div>
    <template #footer>
      <div class="flex items-center justify-end gap-2">
        <el-button
          v-if="canTest && source"
          :loading="testing"
          :disabled="testing || saving"
          data-testid="market-source-test-btn"
          @click="onTest"
        >
          {{ t("pluginMarket.sourceTestAction") }}
        </el-button>
        <el-button
          :disabled="saving || testing"
          data-testid="market-source-cancel-btn"
          @click="onCancel"
        >
          {{ t("pluginMarket.sourceCancel") }}
        </el-button>
        <el-button
          type="primary"
          :loading="saving"
          :disabled="saving || testing"
          data-testid="market-source-save-btn"
          @click="onSave"
        >
          {{ t("pluginMarket.sourceSave") }}
        </el-button>
      </div>
    </template>
  </OverlayDrawer>
</template>
