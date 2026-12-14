<script lang="ts" setup>
import { computed, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  settingsCaptchaRiskApi,
  type CaptchaRiskPolicy,
  type CaptchaRiskSimulation
} from "@/api/system/settings";
import { hasAuth } from "@/router/utils";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

defineOptions({ name: "CaptchaRiskPolicyPanel" });

const { t } = useI18n();
const canRead = hasAuth("policy:SecurityCaptchaRisk");
const canSimulate = hasAuth("simulate:SecurityCaptchaRisk");
const loading = ref(false);
const loadError = ref("");
const policy = ref<CaptchaRiskPolicy | null>(null);
const hits = ref<string[]>([]);
const score = ref<number | null>(null);
const simulating = ref(false);
const result = ref<CaptchaRiskSimulation | null>(null);

const MODE_KEYS: Record<string, string> = {
  off: "settingCaptcha.policyModeOff",
  shadow: "settingCaptcha.policyModeShadow",
  enforce: "settingCaptcha.policyModeEnforce"
};
const DECISION_KEYS: Record<string, string> = {
  allow: "settingCaptcha.policyDecisionAllow",
  light: "settingCaptcha.policyDecisionLight",
  challenge: "settingCaptcha.policyDecisionChallenge",
  hard: "settingCaptcha.policyDecisionHard",
  deny: "settingCaptcha.policyDecisionDeny"
};

const modeText = computed(() => {
  const value = policy.value?.mode ?? "off";
  const key = MODE_KEYS[value];
  return key ? t(key) : value;
});
const decisionText = (value: string) => {
  const key = DECISION_KEYS[value];
  return key ? t(key) : value;
};
const thresholdText = computed(() => {
  const values = policy.value?.thresholds ?? {};
  return ["allow", "light", "hard", "deny"]
    .map(key => `${decisionText(key)} ${values[key] ?? "-"}`)
    .join(" / ");
});
const resultType = computed(() => {
  if (result.value?.decision === "deny") return "error";
  if (result.value?.decision === "allow") return "success";
  return "warning";
});

async function load() {
  if (!canRead) return;
  loading.value = true;
  loadError.value = "";
  try {
    const res = await settingsCaptchaRiskApi.policy();
    if (isSuccess(res)) {
      policy.value = res.data ?? null;
    } else {
      loadError.value = String(
        res.detail || t("settingCaptcha.policyLoadFailed")
      );
    }
  } catch (error) {
    loadError.value =
      normalizeError(error).detail || t("settingCaptcha.policyLoadFailed");
  } finally {
    loading.value = false;
  }
}

async function simulate() {
  if (!canSimulate || simulating.value) return;
  if (!hits.value.length && score.value === null) {
    message(t("settingCaptcha.policySimulateNeedInput"), { type: "warning" });
    return;
  }
  simulating.value = true;
  result.value = null;
  try {
    const params = hits.value.length
      ? { hits: hits.value }
      : { score: score.value ?? 0 };
    const res = await settingsCaptchaRiskApi.simulate(params);
    if (isSuccess(res)) {
      result.value = res.data ?? null;
    } else {
      message(String(res.detail || t("settingCaptcha.policySimulateFailed")), {
        type: "error"
      });
    }
  } catch (error) {
    message(
      normalizeError(error).detail || t("settingCaptcha.policySimulateFailed"),
      { type: "error" }
    );
  } finally {
    simulating.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section
    v-loading="loading"
    class="mt-4 rounded-lg border border-(--el-border-color-lighter) p-3"
    data-testid="captcha-risk-policy"
  >
    <div class="mb-2 flex-bc gap-3">
      <div>
        <h4 class="text-sm font-medium">
          {{ t("settingCaptcha.policyTitle") }}
        </h4>
        <p class="text-xs text-(--el-text-color-secondary)">
          {{ t("settingCaptcha.policyDesc") }}
        </p>
      </div>
      <el-button link size="small" @click="load">
        {{ t("settingCaptcha.policyRetry") }}
      </el-button>
    </div>

    <div
      v-if="loadError"
      class="flex items-center gap-2 py-2 text-sm text-(--el-color-danger)"
      data-testid="captcha-risk-policy-error"
    >
      <span>{{ loadError }}</span>
      <el-button link type="primary" size="small" @click="load">
        {{ t("settingCaptcha.policyRetry") }}
      </el-button>
    </div>

    <div v-else-if="policy" class="space-y-3">
      <div class="flex flex-wrap items-center gap-2">
        <el-tag size="small">
          {{
            t("labels.labelValue", {
              label: t("settingCaptcha.policyMode"),
              value: modeText
            })
          }}
        </el-tag>
        <el-tag type="info" size="small">
          {{
            t("settingCaptcha.policyRulesCount", {
              count: policy.rules.length
            })
          }}
        </el-tag>
        <span class="text-xs text-(--el-text-color-secondary)">
          {{
            t("labels.labelValue", {
              label: t("settingCaptcha.policyThresholds"),
              value: thresholdText
            })
          }}
        </span>
      </div>

      <el-descriptions :column="3" border size="small">
        <el-descriptions-item
          v-for="range in policy.decisions"
          :key="range.decision"
          :label="decisionText(range.decision)"
        >
          {{ range.min_score }} ~ {{ range.max_score }}
        </el-descriptions-item>
      </el-descriptions>

      <div class="border-t border-(--el-border-color-lighter) pt-3">
        <h4 class="mb-2 text-sm font-medium">
          {{ t("settingCaptcha.policySimulateTitle") }}
        </h4>
        <div class="flex flex-wrap items-end gap-2">
          <el-select
            v-model="hits"
            multiple
            collapse-tags
            class="w-64"
            :placeholder="t('settingCaptcha.policySimulateHitsPlaceholder')"
            :aria-label="t('settingCaptcha.policySimulateHits')"
          >
            <el-option
              v-for="rule in policy.rules"
              :key="rule.code"
              :label="`${rule.code} (${rule.score})`"
              :value="rule.code"
            />
          </el-select>
          <el-input-number
            v-model="score"
            :min="0"
            :max="100"
            :aria-label="t('settingCaptcha.policySimulateScore')"
          />
          <el-button
            type="primary"
            :loading="simulating"
            :disabled="!canSimulate"
            data-testid="captcha-risk-simulate"
            @click="simulate"
          >
            {{ t("settingCaptcha.policySimulateRun") }}
          </el-button>
        </div>
        <el-alert
          v-if="result"
          class="mt-2"
          :type="resultType"
          :closable="false"
          show-icon
          data-testid="captcha-risk-simulate-result"
        >
          <template #title>
            {{ t("settingCaptcha.policySimulateScoreLabel") }}:
            {{ result.score }} ·
            {{ t("settingCaptcha.policySimulateDecision") }}:
            {{ decisionText(result.decision) }}
          </template>
          <div class="text-xs">
            {{ t("settingCaptcha.policySimulateReasons") }}:
            {{
              result.reasons.length
                ? result.reasons.join(", ")
                : t("settingCaptcha.policyNoReasons")
            }}
          </div>
        </el-alert>
      </div>
    </div>
  </section>
</template>
