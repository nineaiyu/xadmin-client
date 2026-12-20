<script lang="ts" setup>
import { onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import {
  systemConfigApi,
  type PackageSettingEntry,
  type PackageSettingSchema
} from "@/api/system/config/system";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import PackageSettingControl from "./PackageSettingControl.vue";
import {
  createPackageDraft,
  formatPackageDefault,
  packageEntryLabel,
  serializePackageDraft,
  type PackageDraftError
} from "../utils/packageSettings";

/**
 * 插件配置抽屉：按各包声明的 settings.schema.json 渲染配置表单。
 *
 * 逐条保存：按条目类型/枚举做本地序列化校验后调用保存接口，成功后仅刷新
 * 该包条目当前值（保留同包其他条目的未保存草稿）；密钥条目留空表示不修改。
 */
defineOptions({ name: "PackageSettingsDrawer" });

const { t } = useI18n();

const packages = ref<PackageSettingSchema[]>([]);
const loading = ref(false);
const loadFailed = ref(false);
const drafts = reactive<Record<string, unknown>>({});
const savingKey = ref("");

const draftKey = (packageId: string, key: string) => `${packageId}::${key}`;

const draftErrorText = (error: PackageDraftError): string => {
  switch (error) {
    case "invalidJson":
      return t("configSystem.pluginSettingsInvalidJson");
    case "jsonArrayRequired":
      return t("configSystem.pluginSettingsJsonArrayRequired");
    case "jsonObjectRequired":
      return t("configSystem.pluginSettingsJsonObjectRequired");
    case "integerRequired":
      return t("configSystem.pluginSettingsIntegerRequired");
    default:
      return t("configSystem.pluginSettingsNumberRequired");
  }
};

const applyPackageEntries = (
  packageId: string,
  entries: PackageSettingEntry[],
  resetKeys: string[] = []
) => {
  const target = packages.value.find(item => item.package_id === packageId);
  if (target) target.entries = entries;
  entries.forEach(entry => {
    const id = draftKey(packageId, entry.key);
    if (resetKeys.includes(entry.key) || !(id in drafts)) {
      drafts[id] = createPackageDraft(entry);
    }
  });
};

const loadSchemas = async (resetDrafts = false) => {
  if (loading.value) return;
  loading.value = true;
  loadFailed.value = false;
  const res = await systemConfigApi.packageSchemas().catch(normalizeError);
  loading.value = false;
  const data = res?.data ?? null;
  if (!isSuccess(res) || !data || !Array.isArray(data.packages)) {
    loadFailed.value = true;
    message(String(res?.detail || t("configSystem.pluginSettingsLoadFailed")), {
      type: "error"
    });
    return;
  }
  if (resetDrafts) {
    Object.keys(drafts).forEach(key => delete drafts[key]);
  }
  packages.value = data.packages;
  data.packages.forEach(pkg =>
    applyPackageEntries(pkg.package_id, pkg.entries)
  );
};

const refreshPackage = async (packageId: string, savedKey: string) => {
  const res = await systemConfigApi.packageSchemas().catch(normalizeError);
  const data = res?.data ?? null;
  if (!isSuccess(res) || !data || !Array.isArray(data.packages)) return;
  const fresh = data.packages.find(item => item.package_id === packageId);
  if (fresh) applyPackageEntries(packageId, fresh.entries, [savedKey]);
};

const updateDraft = (packageId: string, key: string, value: unknown) => {
  drafts[draftKey(packageId, key)] = value;
};

const saveEntry = async (
  pkg: PackageSettingSchema,
  entry: PackageSettingEntry
) => {
  if (savingKey.value) return;
  const id = draftKey(pkg.package_id, entry.key);
  const serialized = serializePackageDraft(entry, drafts[id]);
  if (!serialized.ok) {
    message(draftErrorText(serialized.error), { type: "warning" });
    return;
  }
  savingKey.value = id;
  const res = await systemConfigApi
    .savePackageSetting({
      package_id: pkg.package_id,
      key: entry.key,
      value: serialized.value
    })
    .catch(normalizeError);
  savingKey.value = "";
  if (!isSuccess(res)) {
    message(String(res?.detail || t("configSystem.pluginSettingsSaveFailed")), {
      type: "error"
    });
    return;
  }
  const saved = res?.data as { restart_required?: boolean } | null | undefined;
  if (saved?.restart_required) {
    message(t("configSystem.pluginSettingsRestartRequired"), {
      type: "warning"
    });
  } else {
    message(t("configSystem.pluginSettingsSaved"), { type: "success" });
  }
  await refreshPackage(pkg.package_id, entry.key);
};

onMounted(() => loadSchemas(true));
</script>

<template>
  <div v-loading="loading" class="flex flex-col gap-4">
    <el-alert
      v-if="loadFailed"
      type="error"
      :closable="false"
      :title="t('configSystem.pluginSettingsLoadFailed')"
    />
    <el-empty
      v-if="!loading && !loadFailed && !packages.length"
      :description="t('configSystem.pluginSettingsEmpty')"
    />
    <section
      v-for="pkg in packages"
      :key="pkg.package_id"
      class="rounded border border-(--el-border-color-lighter) p-3"
    >
      <header class="mb-2 flex flex-wrap items-center gap-2">
        <span class="font-semibold">{{ pkg.name || pkg.package_id }}</span>
        <el-tag size="small" effect="plain">{{ pkg.package_id }}</el-tag>
        <el-tag v-if="pkg.version" size="small" effect="plain">
          v{{ pkg.version }}
        </el-tag>
      </header>
      <p class="mb-2 text-xs text-(--el-text-color-secondary)">
        {{ t("configSystem.pluginSettingsSchemaPath", { path: pkg.path }) }}
      </p>
      <el-alert
        v-if="pkg.schema_error"
        type="warning"
        :closable="false"
        :title="
          t('configSystem.pluginSettingsSchemaError', {
            message: pkg.schema_error.message
          })
        "
      />
      <div v-else class="flex flex-col gap-3">
        <div
          v-for="entry in pkg.entries"
          :key="entry.key"
          class="flex flex-col gap-2 border-t border-(--el-border-color-lighter) pt-3 first:border-t-0 first:pt-0"
        >
          <div class="flex flex-col gap-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ packageEntryLabel(entry) }}</span>
              <span class="text-xs text-(--el-text-color-secondary)">
                {{ entry.key }}
              </span>
              <el-tag
                v-if="entry.secret"
                size="small"
                type="danger"
                effect="plain"
              >
                {{ t("configSystem.pluginSettingsSecret") }}
              </el-tag>
              <el-tag
                v-if="entry.requires_restart"
                size="small"
                type="warning"
                effect="plain"
              >
                {{ t("configSystem.pluginSettingsRequiresRestart") }}
              </el-tag>
            </div>
            <p
              v-if="entry.description"
              class="text-xs text-(--el-text-color-secondary)"
            >
              {{ entry.description }}
            </p>
            <p
              v-if="entry.has_default"
              class="text-xs text-(--el-text-color-secondary)"
            >
              {{
                t("configSystem.pluginSettingsDefault", {
                  value: formatPackageDefault(entry)
                })
              }}
            </p>
          </div>
          <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1">
              <PackageSettingControl
                :entry="entry"
                :model-value="drafts[draftKey(pkg.package_id, entry.key)]"
                @update:model-value="
                  value => updateDraft(pkg.package_id, entry.key, value)
                "
              />
            </div>
            <el-button
              size="small"
              type="primary"
              :loading="savingKey === draftKey(pkg.package_id, entry.key)"
              :disabled="
                Boolean(savingKey) &&
                savingKey !== draftKey(pkg.package_id, entry.key)
              "
              @click="saveEntry(pkg, entry)"
            >
              {{ t("configSystem.pluginSettingsSave") }}
            </el-button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
