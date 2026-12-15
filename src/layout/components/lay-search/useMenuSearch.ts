import { computed, ref, shallowRef } from "vue";
import { useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import { cloneDeep } from "@pureadmin/utils";
import { useDebounceFn } from "@vueuse/core";
import type { GlobalSearchGroup } from "@/api/system/search";
import { hasAuth } from "@/router/utils";
import { usePermissionStoreHook } from "@/store/modules/permission";
import { flatMenuTree, matchMenuKeyword } from "./menuSearchFilter";
import { useGlobalSearch } from "./useGlobalSearch";
import type { optionsItem } from "./types";

/**
 * 菜单检索状态：关键词、命中结果（树扁平化 + 拼音兜底，见 menuSearchFilter）、
 * 激活项与全局（跨实体）检索分组。输入防抖 300ms 后统一检索。
 */
export function useMenuSearch(options: { close: () => void }) {
  const router = useRouter();
  const { locale } = useI18n();
  const keyword = ref("");
  const activePath = ref("");
  const resultOptions = shallowRef<optionsItem[]>([]);
  // 「问 AI」入口权限：与 AI 控制台问答入口（docs）同一权限点，无权限不出现
  const askAiAuth = computed(() => hasAuth("ask:AiAssistant"));
  const {
    globalGroups,
    globalLoading,
    globalSearchAuth,
    fetchGlobalResults,
    resetGlobalResults
  } = useGlobalSearch(keyword);

  const menusData = computed(() => {
    return cloneDeep(usePermissionStoreHook().wholeMenus);
  });

  /** 查询：标题子串命中 + 中文拼音兜底（判定见 matchMenuKeyword） */
  async function search() {
    resultOptions.value = flatMenuTree(menusData.value).filter(menu =>
      matchMenuKeyword(menu, keyword.value, locale.value)
    );
    activePath.value =
      resultOptions.value?.length > 0 ? resultOptions.value[0].path : "";
    await fetchGlobalResults();
  }

  const handleSearch = useDebounceFn(search, 300);

  /** 跳转到命中实体对应的页面：有承接字段时携带关键词（列表页 routeParams
   *  装配自动过滤到命中），无承接字段跳转由该页面自身的搜索能力承接 */
  function goGlobalResult(group: GlobalSearchGroup) {
    const keywordQuery = group.search_field
      ? { [group.search_field]: keyword.value.trim() }
      : {};
    router.push({ path: group.route, query: keywordQuery });
    options.close();
  }

  /** 问 AI：跳 AI 控制台问答入口并携带搜索词（控制台读 query 预填输入框） */
  function runAskAi() {
    const question = keyword.value.trim();
    if (!question) return;
    router.push({ path: "/integration/ai/index", query: { q: question } });
    options.close();
  }

  /** 关闭后清空检索态（延时由调用方负责，避免动画期间结果区闪空） */
  function resetSearch() {
    resultOptions.value = [];
    keyword.value = "";
    resetGlobalResults();
  }

  return {
    keyword,
    activePath,
    resultOptions,
    globalGroups,
    globalLoading,
    globalSearchAuth,
    askAiAuth,
    menusData,
    handleSearch,
    goGlobalResult,
    runAskAi,
    resetSearch
  };
}
