<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { isSuccess } from "@/api/types";
import { message } from "@/utils/message";
import { menuApi } from "@/api/system/menu";
import type { MenuPermissionPreview } from "@/api/system/menu";
import {
  ReReadonlyTable,
  type ReadonlyColumn
} from "@/components/ReReadonlyTable";
import { displayTitle } from "../utils/useMenuFilter";
import type { MenuRow, MenuUrlItem } from "../utils/types";
import { normalizeError } from "@/utils/apiError";

/**
 * 权限码批量生成：选择后端视图 → dry_run 预览「将新建 C- / 将覆盖 U-」清单 → 确认执行。
 *
 * 预览与执行共用后端同一构造逻辑（`MenuViewSet._build_permission_items`），
 * 所见即所得；旧实现只能「盲勾即写」，无从判断会新建还是覆盖。
 */

const props = withDefaults(
  defineProps<{
    row: MenuRow;
    menuUrlList?: MenuUrlItem[];
  }>(),
  { menuUrlList: () => [] }
);

const { t } = useI18n();
const views = ref<string[]>([]);
const component = ref(props.row?.name ?? "");
const skipExisting = ref(true);
const preview = ref<MenuPermissionPreview | null>(null);
const loading = ref(false);

const viewOptions = computed(() => {
  const map = new Map<string, { value: string; label: string; hint: string }>();
  props.menuUrlList.forEach(item => {
    const view = item.view;
    if (!view || item.name === "#" || map.has(view)) return;
    map.set(view, {
      value: view,
      label: view.split(".").pop() ?? view,
      hint: String(item.label ?? item.url ?? "")
    });
  });
  return [...map.values()];
});

/** 单选视图时按视图名推断权限标识后缀（可再手工修改） */
const onViewsChange = (value: string[]) => {
  if (value.length === 1) {
    component.value = (value[0].split(".").pop() ?? "")
      .replace("ViewSet", "")
      .replace("APIView", "");
  } else {
    component.value = props.row?.name ?? "";
  }
};

/** 预览清单列：动作列走具名插槽渲染标签，其余为纯文本 */
const previewColumns = computed<ReadonlyColumn[]>(() => [
  { slot: "action", label: t("systemMenu.preview.action"), width: 88 },
  { prop: "name", label: t("systemMenu.permissionCode"), minWidth: 200 },
  { prop: "method", label: t("systemMenu.requestMethod"), width: 90 },
  {
    prop: "path",
    label: t("systemMenu.permissionPath"),
    minWidth: 220,
    showOverflowTooltip: true
  }
]);

/** 空态文案：未选视图 → 引导选择；已选但无新权限点 → 说明已覆盖 */
const previewEmptyText = computed(() =>
  views.value.length
    ? t("systemMenu.preview.empty")
    : t("systemMenu.preview.pickViews")
);

let timer: ReturnType<typeof setTimeout> | null = null;
/** 预览请求序号：300ms 防抖只清定时器，在途请求的慢响应不得覆盖新预览 */
let previewSeq = 0;
const fetchPreview = () => {
  if (timer) clearTimeout(timer);
  if (!views.value.length) {
    // 清空视图即作废在途预览：上一个视图的慢响应不得回填成「当前预览」，
    // 加载态也必须立刻收口（在途请求的 finally 已因序号过期被丢弃）
    previewSeq += 1;
    preview.value = null;
    loading.value = false;
    return;
  }
  timer = setTimeout(async () => {
    const seq = ++previewSeq;
    loading.value = true;
    try {
      const res = await menuApi.permissions(props.row.pk, {
        views: views.value,
        component: component.value,
        skip_existing: skipExisting.value,
        dry_run: true
      });
      if (seq !== previewSeq) return;
      if (isSuccess(res)) {
        preview.value = res.data ?? null;
      } else {
        preview.value = null;
        message(t("results.failedWithDetail", { detail: res.detail }), {
          type: "error"
        });
      }
    } catch (error) {
      if (seq !== previewSeq) return;
      preview.value = null;
      message(normalizeError(error).detail || t("results.failed"), {
        type: "error"
      });
    } finally {
      if (seq === previewSeq) loading.value = false;
    }
  }, 300);
};

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

watch([views, component, skipExisting], fetchPreview);

/** 确认执行：落库（同一端点去掉 dry_run） */
const submit = async (): Promise<boolean> => {
  if (!views.value.length) {
    message(t("systemMenu.permissionViewsRequired"), { type: "warning" });
    return false;
  }
  const res = await menuApi
    .permissions(props.row.pk, {
      views: views.value,
      component: component.value,
      skip_existing: skipExisting.value
    })
    .catch(normalizeError);
  if (!isSuccess(res)) {
    message(t("results.failedWithDetail", { detail: res.detail }), {
      type: "error"
    });
    return false;
  }
  message(t("results.success"), { type: "success" });
  return true;
};

defineExpose({ submit });
</script>

<template>
  <el-form label-width="110px" @submit.prevent>
    <el-form-item :label="t('systemMenu.menu')">
      <el-input :model-value="displayTitle(row)" disabled />
    </el-form-item>
    <el-form-item :label="t('systemMenu.menuView')" required>
      <el-select
        v-model="views"
        class="w-full"
        filterable
        multiple
        :placeholder="t('systemMenu.menuView')"
        @change="onViewsChange"
      >
        <el-option
          v-for="item in viewOptions"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        >
          <span class="float-left">{{ item.label }}</span>
          <span class="menu-permission__hint">{{ item.hint }}</span>
        </el-option>
      </el-select>
    </el-form-item>
    <el-form-item :label="t('systemMenu.codeSuffix')">
      <template #label>
        <el-tooltip :content="t('systemMenu.codeSuffixTip')" placement="top">
          <span>{{ t("systemMenu.codeSuffix") }}</span>
        </el-tooltip>
      </template>
      <el-input v-model="component" clearable />
    </el-form-item>
    <el-form-item :label="t('systemMenu.skipExistingData')">
      <el-switch v-model="skipExisting" />
    </el-form-item>

    <el-alert
      :closable="false"
      show-icon
      type="info"
      :title="t('systemMenu.permissionPreviewTip')"
    />

    <div v-loading="loading" class="menu-permission__preview">
      <ReReadonlyTable
        :columns="previewColumns"
        :empty-text="previewEmptyText"
        :max-height="240"
        :rows="preview?.results ?? []"
        size="small"
      >
        <template #action="{ row: item }">
          <el-tag
            :type="item.action === 'create' ? 'success' : 'warning'"
            effect="light"
            size="small"
          >
            {{
              item.action === "create"
                ? t("systemMenu.preview.create")
                : t("systemMenu.preview.update")
            }}
          </el-tag>
        </template>
      </ReReadonlyTable>
    </div>

    <div v-if="preview?.results?.length" class="menu-permission__summary">
      {{
        t("systemMenu.preview.summary", {
          create: preview.create_count,
          update: preview.update_count
        })
      }}
    </div>
  </el-form>
</template>

<style lang="scss" scoped>
.menu-permission {
  &__hint {
    float: right;
    font-size: var(--el-font-size-small);
    color: var(--el-text-color-regular);
  }

  &__preview {
    min-height: 160px;
    margin-top: var(--space-2);
  }

  &__summary {
    margin-top: var(--space-2);
    font-size: var(--el-font-size-small);
    color: var(--el-text-color-regular);
  }
}
</style>
