<script lang="ts" setup>
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useConfirm } from "@/hooks/useConfirm";
import {
  FLAVOR_LABELS,
  formatGroupRoleMap,
  parseGroupRoleMap,
  type OAuthFlavor,
  type OAuthProvider
} from "../utils/oauthProvider";

defineOptions({ name: "OAuthProviderCard" });

const props = defineProps<{
  flavors: OAuthFlavor[];
  canEdit: boolean;
  canTest: boolean;
  /** 该提供方正在执行发现（外呼 IdP，网络抖动可达十余秒）：按钮转圈并禁用 */
  testing?: boolean;
}>();

const emit = defineEmits<{
  remove: [];
  test: [provider: OAuthProvider];
}>();

const provider = defineModel<OAuthProvider>({ required: true });
const { t } = useI18n();
const advanced = ref<string[]>([]);
const groupMapError = ref("");

const flavorOptions = computed(() =>
  props.flavors.length
    ? props.flavors.map(item => ({
        value: item.key,
        label: FLAVOR_LABELS[item.key] ?? item.key
      }))
    : Object.entries(FLAVOR_LABELS).map(([value, label]) => ({ value, label }))
);

/**
 * 组到角色映射用「本地文本 + 校验后写回」：直接 computed 双向绑定时，
 * 输入过程中的非法中间态（如刚删掉一个引号）会被 setter 拒绝并回弹旧值，
 * 用户无法逐字编辑，只能整段粘贴合法 JSON。
 */
const groupMapText = ref(formatGroupRoleMap(provider.value));

watch(groupMapText, text => {
  const parsed = parseGroupRoleMap(text);
  if (parsed === null) {
    groupMapError.value = t("oauthProvider.groupMapInvalid");
    return;
  }
  groupMapError.value = "";
  provider.value.group_role_map = parsed;
});

// 外部改写（切换渠道预设 / 重新拉取配置）时同步文本；语义相同的格式化差异不回写
watch(
  () => provider.value.group_role_map,
  map => {
    const current = parseGroupRoleMap(groupMapText.value);
    if (
      current !== null &&
      JSON.stringify(current) === JSON.stringify(map ?? {})
    )
      return;
    groupMapText.value = formatGroupRoleMap({
      ...provider.value,
      group_role_map: map
    });
  },
  { deep: true }
);

const onFlavorChange = (flavor: string) => {
  const preset = props.flavors.find(item => item.key === flavor)?.preset ?? {};
  for (const [key, value] of Object.entries(preset)) {
    if (!provider.value[key]) provider.value[key] = value;
  }
};

const runTest = () => {
  emit("test", { ...provider.value });
};

const confirm = useConfirm();

const confirmRemove = async () => {
  if (!provider.value.key) {
    emit("remove");
    return;
  }
  const ok = await confirm(
    t("oauthProvider.removeConfirm", {
      name: provider.value.name || provider.value.key
    }),
    { title: t("oauthProvider.remove"), danger: true }
  );
  if (ok) emit("remove");
};

const showSecretHint = computed(() =>
  provider.value.client_secret_configured
    ? t("oauthProvider.secretConfigured")
    : ""
);

// 同页多个卡片各有一组开关：可访问名带上提供方名称才能区分
const providerLabel = computed(
  () => provider.value.name || provider.value.key || t("oauthProvider.unnamed")
);

const enabledLabel = computed(() =>
  t("oauthProvider.enableSwitch", { name: providerLabel.value })
);

const autoCreateLabel = computed(() =>
  t("oauthProvider.autoCreateSwitch", { name: providerLabel.value })
);
</script>

<template>
  <el-card shadow="never" class="oauth-provider-card">
    <template #header>
      <div class="flex-bc flex-wrap gap-2">
        <div class="flex items-center gap-3">
          <el-switch
            v-model="provider.enabled"
            :disabled="!canEdit"
            :aria-label="enabledLabel"
          />
          <span class="font-medium">
            {{ provider.name || t("oauthProvider.unnamed") }}
          </span>
          <el-tag size="small" type="info">
            {{ FLAVOR_LABELS[provider.flavor] ?? provider.flavor }}
          </el-tag>
        </div>
        <div class="flex items-center gap-2">
          <el-button
            v-if="canTest"
            size="small"
            :loading="Boolean(testing)"
            :disabled="Boolean(testing)"
            @click="runTest"
          >
            {{
              provider.flavor === "oidc"
                ? t("oauthProvider.testDiscovery")
                : t("oauthProvider.testConnectivity")
            }}
          </el-button>
          <el-button
            v-if="canEdit"
            size="small"
            type="danger"
            plain
            @click="confirmRemove"
          >
            {{ t("oauthProvider.remove") }}
          </el-button>
        </div>
      </div>
    </template>
    <el-form label-position="top" :disabled="!canEdit">
      <div class="grid gap-3 md:grid-cols-2">
        <el-form-item :label="t('oauthProvider.name')" required>
          <el-input v-model="provider.name" maxlength="128" />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.key')" required>
          <el-input
            v-model="provider.key"
            maxlength="64"
            :placeholder="t('oauthProvider.keyPlaceholder')"
          />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.flavor')">
          <el-select
            v-model="provider.flavor"
            class="w-full"
            @change="onFlavorChange"
          >
            <el-option
              v-for="item in flavorOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="t('oauthProvider.clientId')" required>
          <el-input v-model="provider.client_id" maxlength="256" />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.clientSecret')">
          <el-input
            v-model="provider.client_secret"
            type="password"
            show-password
            :placeholder="showSecretHint"
          />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.scope')">
          <el-input v-model="provider.scope" />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.subjectField')">
          <el-input v-model="provider.subject_field" />
        </el-form-item>
        <el-form-item :label="t('oauthProvider.autoCreate')">
          <el-switch
            v-model="provider.auto_create"
            :aria-label="autoCreateLabel"
          />
        </el-form-item>
      </div>
      <el-collapse v-model="advanced">
        <el-collapse-item :title="t('oauthProvider.advanced')" name="advanced">
          <div class="grid gap-3 md:grid-cols-2">
            <el-form-item :label="t('oauthProvider.issuer')">
              <el-input
                v-model="provider.issuer"
                placeholder="https://idp.example.com"
              />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.discoveryUrl')">
              <el-input
                v-model="provider.discovery_url"
                :placeholder="t('oauthProvider.discoveryPlaceholder')"
              />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.authorizeUrl')">
              <el-input v-model="provider.authorize_url" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.tokenUrl')">
              <el-input v-model="provider.token_url" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.userinfoUrl')">
              <el-input v-model="provider.userinfo_url" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.jwksUri')">
              <el-input v-model="provider.jwks_uri" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.groupsField')">
              <el-input v-model="provider.groups_field" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.nicknameClaim')">
              <el-input v-model="provider.nickname_claim" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.emailClaim')">
              <el-input v-model="provider.email_claim" />
            </el-form-item>
            <el-form-item :label="t('oauthProvider.phoneClaim')">
              <el-input v-model="provider.phone_claim" />
            </el-form-item>
            <el-form-item
              v-if="provider.flavor === 'wecom'"
              :label="t('oauthProvider.agentId')"
            >
              <el-input v-model="provider.agent_id" />
            </el-form-item>
          </div>
          <el-form-item :label="t('oauthProvider.groupRoleMap')">
            <el-input
              v-model="groupMapText"
              type="textarea"
              :rows="4"
              :placeholder="t('oauthProvider.groupRoleMapPlaceholder')"
            />
            <div v-if="groupMapError" class="text-sm text-(--el-color-danger)">
              {{ groupMapError }}
            </div>
          </el-form-item>
        </el-collapse-item>
      </el-collapse>
    </el-form>
  </el-card>
</template>

<style scoped lang="scss">
.oauth-provider-card {
  margin-bottom: var(--space-3);
}
</style>
