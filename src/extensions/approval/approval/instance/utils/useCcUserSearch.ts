import { ref } from "vue";

import { searchUserApi } from "@/api/system/search";
import { isSuccess } from "@/api/types";
import { createRequestSeqGuard } from "@/utils/requestSeq";

/** 抄送人候选（后端只存用户名，昵称仅来自搜索接口） */
export type CcUserOption = { username: string; label: string };

/**
 * 抄送人选择：用户名远程搜索（与流程设计器同口径）。
 *
 * 请求序号守卫：快速输入时旧响应后到不得覆盖新选项（防抖只降频不消乱序），
 * 且仅最新一次请求负责收口 loading。
 */
export function useCcUserSearch() {
  const userOptions = ref<CcUserOption[]>([]);
  const userLoading = ref(false);
  const searchSeq = createRequestSeqGuard();

  /** 已选用户并入选项：未搜索时也能看到已选人员（后端只存用户名，无法反查昵称） */
  function ensureUserOption(username: string) {
    if (!username) return;
    if (!userOptions.value.some(item => item.username === username)) {
      userOptions.value.push({ username, label: username });
    }
  }

  async function searchUsers(query: string) {
    if (!query) return;
    const ticket = searchSeq.start();
    userLoading.value = true;
    try {
      // http 层失败已统一提示，归一为 null：搜索静默收尾即可
      const res = await searchUserApi
        .list({ page: 1, size: 20, username: query })
        .catch(() => null);
      if (!searchSeq.isLatest(ticket)) return; // 过期响应：更新的搜索已发起
      if (res && isSuccess(res) && res.data) {
        const rows =
          (
            res.data as {
              results?: Array<{ username: string; nickname?: string }>;
            }
          ).results ?? [];
        const fetched = rows.map(user => ({
          username: user.username,
          label: user.nickname
            ? `${user.nickname}(${user.username})`
            : user.username
        }));
        const fetchedNames = new Set(fetched.map(item => item.username));
        userOptions.value = [
          ...fetched,
          ...userOptions.value.filter(item => !fetchedNames.has(item.username))
        ];
      }
    } finally {
      // 仅最新一次请求负责收口 loading：过期响应后到不得提前关掉新请求的加载态
      if (searchSeq.isLatest(ticket)) userLoading.value = false;
    }
  }

  return { userOptions, userLoading, ensureUserOption, searchUsers };
}
