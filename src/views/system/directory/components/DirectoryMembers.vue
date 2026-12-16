<script lang="ts" setup>
import ReEmpty from "@/components/ReEmpty";
import { h, nextTick, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { deviceDetection } from "@pureadmin/utils";
import {
  directoryApi,
  listDirectory,
  type DirectoryMember
} from "@/api/identity/directory";
import { isSuccess } from "@/api/types";
import { buildDirectoryParams } from "../utils/directoryParams";
import { usePagedList } from "@/hooks/usePagedList";
import { syncPaginationA11y } from "@/utils/tableA11y";
import { message } from "@/utils/message";
import { normalizeError } from "@/utils/apiError";
import { addDrawer } from "@/components/ReDrawer";
import { useRenderIcon } from "@/components/ReIcon/src/hooks";
import Search from "~icons/ri/search-line";
import CardView from "~icons/ri/layout-grid-line";
import ListView from "~icons/ri/list-unordered";
import MemberCardGrid from "./MemberCardGrid.vue";
import MemberListTable from "./MemberListTable.vue";
import MemberDetail from "./MemberDetail.vue";

import { drawerSize, DRAWER_NARROW_WIDTH } from "@/components/ReDialog/size";
/**
 * 通讯录右栏：成员名录（服务端分页）。
 *
 * - 数据源 /api/identity/directory（list:SystemDirectory；数据权限随调用者收口）；
 * - 卡片（默认，认人场景）/ 列表（找联系方式场景）两种视图共用同一份数据与分页，
 *   视图渲染见 MemberCardGrid / MemberListTable；
 * - 点击成员打开只读详情抽屉（ReDrawer，无编辑动作）。
 */
defineOptions({ name: "DirectoryMembers" });

const props = defineProps<{
  mode: "dept" | "post";
  dept: string;
  post: string;
  /** 移动端堆叠形态：高度自适应（桌面由分栏容器给出高度） */
  compact?: boolean;
}>();

const { t } = useI18n();

const keyword = ref("");
const tags = ref<string[]>([]);
const tagOptions = ref<Array<{ label: string; value: string }>>([]);
const viewMode = ref<"card" | "list">("card");
/** 加载失败态：与「无成员」分开呈现，避免网络/权限失败伪装成空名录 */
const loadFailed = ref(false);

// 成员名录分页（异常归一与信封判定见 usePagedList；失败点名提示，用户可区分
// 「无人」与「加载失败」）
const {
  loading,
  page,
  size,
  total,
  rows: members,
  load: fetchData
} = usePagedList<DirectoryMember>({
  pageSize: 20,
  fetch: params =>
    listDirectory(
      buildDirectoryParams({
        mode: props.mode,
        dept: props.dept,
        post: props.post,
        keyword: keyword.value,
        tags: tags.value,
        page: params.page,
        size: params.size
      })
    ),
  pickRows: res =>
    (res.data as { results?: DirectoryMember[] } | null)?.results ?? [],
  onFail: res => {
    loadFailed.value = true;
    message(String(res.detail || t("directory.membersLoadFailed")), {
      type: "warning"
    });
  }
});

const loadMembers = async (resetPage = false) => {
  loadFailed.value = false;
  return fetchData(resetPage);
};

/** 分页器所在容器：EP `el-pagination` 的「每页条数」下拉无可访问名入口（框架无 props） */
const rootRef = ref<HTMLElement>();

/**
 * 每页条数下拉的可访问名：EP 在 `el-pagination` 内部渲染该 `el-select`，
 * 框架未暴露名称入口，渲染后补（与列表页同口径，见 `@/utils/tableA11y`）。
 */
watch(
  [page, size, () => members.value.length],
  () =>
    nextTick(() => syncPaginationA11y(rootRef.value, t("tableA11y.pageSize"))),
  { flush: "post", immediate: true }
);

/** 标签候选来自 search-fields 元数据（tag 下拉 choices），不额外要求标签中心权限 */
async function loadTagOptions() {
  // 元数据失败为可选能力降级（标签下拉缺失）：归一异常，不产生 unhandled rejection
  const res = await directoryApi.fields().catch(normalizeError);
  if (!res || !isSuccess(res)) {
    // 可选能力降级：不打断页面，但 DEV 下留痕便于排查「标签下拉为空」
    if (import.meta.env.DEV) {
      console.warn("[directory] 标签候选加载失败，已降级", res?.detail);
    }
    return;
  }
  const field = res.data?.find(item => item.key === "tag");
  tagOptions.value = (field?.choices ?? []).map(choice => ({
    value: String(choice.value),
    label: String(choice.label ?? choice.value)
  }));
}

onMounted(() => {
  loadMembers();
  void loadTagOptions();
});

// 左栏维度/取值变化即刷新（含切换浏览维度）
watch(
  () => [props.mode, props.dept, props.post],
  () => loadMembers(true)
);

function onSearch() {
  loadMembers(true);
}

function openDetail(row: DirectoryMember) {
  addDrawer({
    title: t("directory.memberDetail"),
    size: deviceDetection() ? drawerSize("full") : DRAWER_NARROW_WIDTH,
    destroyOnClose: true,
    hideFooter: true,
    contentRenderer: () => h(MemberDetail, { row })
  });
}
</script>

<template>
  <div
    ref="rootRef"
    class="directory-members bg-bg-card flex flex-col overflow-hidden"
    :class="
      compact ? 'max-h-150 rounded-lg border border-border-light' : 'app-pane'
    "
  >
    <!-- 工具条：关键字搜索 + 总数 + 视图切换 -->
    <div class="flex flex-wrap items-center gap-2 p-3 pb-2">
      <el-input
        v-model="keyword"
        class="max-w-72"
        clearable
        :placeholder="t('directory.searchPlaceholder')"
        @keyup.enter="onSearch"
        @clear="onSearch"
      >
        <template #prefix>
          <el-icon><component :is="useRenderIcon(Search)" /></el-icon>
        </template>
      </el-input>
      <el-button type="primary" @click="onSearch">
        {{ t("directory.search") }}
      </el-button>
      <el-select
        v-if="tagOptions.length"
        v-model="tags"
        class="max-w-60"
        multiple
        collapse-tags
        clearable
        filterable
        :aria-label="t('directory.filterByTag')"
        :placeholder="t('directory.filterByTag')"
        @change="loadMembers(true)"
      >
        <el-option
          v-for="item in tagOptions"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        />
      </el-select>
      <div class="ml-auto flex items-center gap-3">
        <span class="text-sm text-(--el-text-color-secondary)">
          {{ t("directory.total", { n: total }) }}
        </span>
        <el-radio-group v-model="viewMode" size="small">
          <el-radio-button
            value="card"
            :aria-label="t('directory.viewCard')"
            :title="t('directory.viewCard')"
          >
            <el-icon><component :is="useRenderIcon(CardView)" /></el-icon>
          </el-radio-button>
          <el-radio-button
            value="list"
            :aria-label="t('directory.viewList')"
            :title="t('directory.viewList')"
          >
            <el-icon><component :is="useRenderIcon(ListView)" /></el-icon>
          </el-radio-button>
        </el-radio-group>
      </div>
    </div>

    <el-divider class="m-0!" />

    <!-- 成员名录 -->
    <el-scrollbar class="min-h-0 flex-1">
      <div v-loading="loading" class="p-3">
        <MemberCardGrid
          v-if="viewMode === 'card' && members.length"
          :members="members"
          @select="openDetail"
        />
        <MemberListTable
          v-else-if="members.length"
          :members="members"
          @select="openDetail"
        />

        <!-- 失败态只占空名录的位置：已有行时保留数据，失败由提示条告知（重试=再搜一次） -->
        <ReEmpty
          v-if="!loading && !members.length && loadFailed"
          :description="t('directory.membersLoadFailed')"
        >
          <el-button type="primary" @click="loadMembers(true)">
            {{ t("directory.retry") }}
          </el-button>
        </ReEmpty>
        <ReEmpty
          v-else-if="!loading && !members.length"
          :description="t('directory.empty')"
        />
      </div>
    </el-scrollbar>

    <!-- 分页 -->
    <div
      class="flex justify-end border-t border-(--el-border-color-lighter) p-2"
    >
      <el-pagination
        v-model:current-page="page"
        v-model:page-size="size"
        :layout="
          deviceDetection()
            ? 'prev, pager, next'
            : 'prev, pager, next, sizes, jumper'
        "
        :total="total"
        :page-sizes="[10, 20, 50]"
        @current-change="() => loadMembers()"
        @size-change="() => loadMembers(true)"
      />
    </div>
  </div>
</template>
