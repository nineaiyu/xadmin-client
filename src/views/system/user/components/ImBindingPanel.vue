<script lang="ts" setup>
import { onMounted, ref } from "vue";
import {
  ElAlert,
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
  ElOption,
  ElSelect
} from "element-plus";
import { useI18n } from "vue-i18n";
import type { RecordType } from "plus-pro-components";

import { userApi } from "@/api/identity/user";
import { hasAuth } from "@/router/utils";
import { isSuccess } from "@/api/types";
import { useConfirm } from "@/hooks/useConfirm";
import { normalizeError } from "@/utils/apiError";
import { message } from "@/utils/message";

/**
 * 管理员代录 IM 账号（免扫码绑定，审批流外的 IM 三期项）。
 *
 * 与自助扫码绑定共用 UserOAuthBinding：subject 为 IdP 侧唯一标识
 * （钉钉必须填 unionId），写操作由后端落 OperationLog（module=IM:binding）。
 */
const props = defineProps<{ row: RecordType; done?: () => void }>();
const { t } = useI18n();

const PROVIDERS = ["dingtalk", "wecom", "feishu"];
/** 解绑是独立权限点：只有 imBinding 而没有 imUnbind 的角色不应看到按钮（否则点开必 403） */
const canUnbind = hasAuth("imUnbind:SystemUser");
const form = ref({ provider: "dingtalk", subject: "", nickname: "" });
const bindings = ref<
  Array<{
    pk: string;
    provider: string;
    subject: string;
    profile: Record<string, unknown>;
  }>
>([]);
const loading = ref(false);
const loadError = ref("");
const confirm = useConfirm();

async function load() {
  loadError.value = "";
  const res = await userApi.imBindingList(props.row.pk).catch(normalizeError);
  if (isSuccess(res)) {
    bindings.value = res.data ?? [];
    return;
  }
  // 加载失败不能显示成「无绑定」：否则管理员会误判并重复代录
  bindings.value = [];
  loadError.value = String(res.detail || t("results.failed"));
}

async function save() {
  if (!form.value.provider || !form.value.subject.trim()) {
    message(t("imBinding.required"), { type: "error" });
    return;
  }
  loading.value = true;
  const res = await userApi
    .imBinding(props.row.pk, { ...form.value })
    .catch(() => null);
  loading.value = false;
  if (isSuccess(res)) {
    message(t("imBinding.saved"), { type: "success" });
    form.value.subject = "";
    form.value.nickname = "";
    await load();
    props.done?.();
  } else {
    message(String(res?.detail || t("results.failed")), { type: "error" });
  }
}

/** 解绑执行中的 provider（行级转圈 + 防重复） */
const unbindingProvider = ref("");

async function unbind(provider: string) {
  if (unbindingProvider.value) return;
  const ok = await confirm(t("imBinding.unbindConfirm", { provider }), {
    title: t("imBinding.unbind"),
    danger: true
  });
  if (!ok) return;
  unbindingProvider.value = provider;
  try {
    const res = await userApi
      .imUnbind(props.row.pk, provider)
      .catch(normalizeError);
    if (isSuccess(res)) {
      message(t("imBinding.unbound"), { type: "success" });
      await load();
    } else {
      message(String(res?.detail || t("results.failed")), { type: "error" });
    }
  } finally {
    unbindingProvider.value = "";
  }
}

onMounted(load);
</script>

<template>
  <div class="im-binding-panel">
    <ElAlert
      v-if="loadError"
      type="error"
      :title="loadError"
      :closable="false"
      class="mb-3"
    >
      <template #default>
        <el-button link type="primary" @click="load">
          {{ t("buttons.retry") }}
        </el-button>
      </template>
    </ElAlert>
    <el-form :model="form" label-width="110px" class="mb-3">
      <el-form-item :label="t('imBinding.provider')">
        <el-select v-model="form.provider" class="w-48">
          <el-option
            v-for="item in PROVIDERS"
            :key="item"
            :label="item"
            :value="item"
          />
        </el-select>
      </el-form-item>
      <el-form-item :label="t('imBinding.subject')">
        <el-input
          v-model="form.subject"
          :placeholder="t('imBinding.subjectPlaceholder')"
        />
      </el-form-item>
      <el-form-item :label="t('imBinding.nickname')">
        <el-input v-model="form.nickname" />
      </el-form-item>
      <el-form-item :label="t('imBinding.current')">
        <div
          v-if="!loadError && bindings.length === 0"
          class="text-(--el-text-color-secondary)"
        >
          {{ t("imBinding.empty") }}
        </div>
        <div
          v-for="item in bindings"
          :key="item.pk"
          class="flex items-center gap-2 mb-1"
        >
          <el-tag size="small">{{ item.provider }}</el-tag>
          <span>{{ item.subject }}</span>
          <el-button
            v-if="canUnbind"
            link
            type="danger"
            :loading="unbindingProvider === item.provider"
            :disabled="Boolean(unbindingProvider)"
            @click="unbind(item.provider)"
          >
            {{ t("imBinding.unbind") }}
          </el-button>
        </div>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="loading" @click="save">
          {{ t("buttons.confirm") }}
        </el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

<style scoped>
.im-binding-panel {
  padding: 0 var(--space-3);
}
</style>
