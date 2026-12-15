import { computed, ref, shallowRef, type Ref } from "vue";
import { isSuccess } from "@/api/types";
import { searchGlobal, type GlobalSearchGroup } from "@/api/system/search";
import { hasAuth } from "@/router/utils";
import { createRequestSeqGuard } from "@/utils/requestSeq";

/**
 * 全局搜索（菜单之外跨实体检索）。
 *
 * - 权限点用 computed：路由 / 授权异步注册完成前组件可能已挂载，一次性求值会把
 *   「暂时没权限」固化为永久关闭（全局搜索静默失效）；无权限时不发请求（否则输入即 403）；
 * - 请求带序号守卫：300ms 防抖只降低并发窗口、不消除乱序，仅最新一次可写结果与收口 loading；
 * - 失败静默降级为仅菜单结果。
 */
export function useGlobalSearch(keyword: Ref<string>) {
  const globalGroups = shallowRef<GlobalSearchGroup[]>([]);
  const globalLoading = ref(false);
  const globalSearchAuth = computed(() =>
    hasAuth("retrieve:SystemGlobalSearch")
  );
  const globalSearchSeq = createRequestSeqGuard();

  async function fetchGlobalResults() {
    if (!globalSearchAuth.value) return;
    const kw = keyword.value.trim();
    if (!kw) {
      // 清空关键词也使在途请求过期：否则旧词的响应后到会把已清空的结果区回填
      globalSearchSeq.start();
      globalGroups.value = [];
      globalLoading.value = false;
      return;
    }
    const ticket = globalSearchSeq.start();
    globalLoading.value = true;
    try {
      const res = await searchGlobal(kw);
      if (!globalSearchSeq.isLatest(ticket)) return;
      globalGroups.value = isSuccess(res) ? res.data.groups : [];
    } catch {
      if (!globalSearchSeq.isLatest(ticket)) return;
      globalGroups.value = [];
    } finally {
      // 仅最新一次负责收口 loading：过期请求不得提前关掉新请求的加载态
      if (globalSearchSeq.isLatest(ticket)) globalLoading.value = false;
    }
  }

  function resetGlobalResults() {
    globalGroups.value = [];
  }

  return {
    globalGroups,
    globalLoading,
    globalSearchAuth,
    fetchGlobalResults,
    resetGlobalResults
  };
}
