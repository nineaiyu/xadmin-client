import { ref, shallowRef, type Ref } from "vue";
import { usePermissionStoreHook } from "@/store/modules/permission";
import {
  COLLECT_TYPE,
  HISTORY_TYPE,
  getMenuStorage,
  menuCollectKey,
  menuHistoryKey,
  menuHistoryLimit,
  setMenuStorage
} from "./menuSearchStorage";
import { mergeMenuPath } from "./menuSearchFilter";
import type { dragItem, optionsItem } from "./types";

/** 菜单搜索的本地历史 / 收藏（localStorage）：写入（上限见平台 `MenuSearchHistory`）、收藏、删除、拖拽排序 */
export function useMenuSearchHistory(options: {
  resultOptions: Ref<optionsItem[]>;
  activePath: Ref<string>;
}) {
  // 存储键在 setup 期求值（此时平台配置已注入，命名空间可用）
  const historyKey = menuHistoryKey();
  const collectKey = menuCollectKey();
  const limit = menuHistoryLimit();
  const historyOptions = shallowRef<optionsItem[]>([]);
  const historyPath = ref("");

  /** 本地历史 / 收藏补齐当前菜单完整路径（旧存储无 menuPath 时按 path 反查） */
  function hydrate(list: optionsItem[]): optionsItem[] {
    return mergeMenuPath(
      list,
      usePermissionStoreHook().wholeMenus as unknown as optionsItem[]
    );
  }

  /** 获取本地历史记录（历史在前、收藏在后） */
  function getHistory() {
    const searchHistoryList = hydrate(getMenuStorage(historyKey));
    const searchCollectList = hydrate(getMenuStorage(collectKey));
    historyOptions.value = [...searchHistoryList, ...searchCollectList];
    historyPath.value = historyOptions.value[0]?.path;
  }

  /** 删除历史记录（历史 / 收藏按类型定位各自的存储键） */
  function handleDelete(item: optionsItem) {
    const key = item.type === HISTORY_TYPE ? historyKey : collectKey;
    const list = getMenuStorage(key).filter(
      listItem => listItem.path !== item.path
    );
    setMenuStorage(key, list);
    getHistory();
  }

  /** 收藏历史记录：从历史列表摘除并置顶到收藏列表 */
  function handleCollect(item: optionsItem) {
    const searchHistoryList = getMenuStorage(historyKey).filter(
      historyItem => historyItem.path !== item.path
    );
    setMenuStorage(historyKey, searchHistoryList);
    const searchCollectList = getMenuStorage(collectKey);
    if (
      !searchCollectList.some(collectItem => collectItem.path === item.path)
    ) {
      searchCollectList.unshift({ ...item, type: COLLECT_TYPE });
      setMenuStorage(collectKey, searchCollectList);
    }
    getHistory();
  }

  /** 存储搜索记录（已收藏的菜单不再进历史；超上限丢弃最旧一条） */
  function saveHistory() {
    const found = options.resultOptions.value.find(
      item => item.path === options.activePath.value
    );
    if (!found) return;
    const { path, meta } = found;
    const isCollected = getMenuStorage(collectKey).some(
      item => item.path === path
    );
    if (isCollected) return;
    const searchHistoryList = getMenuStorage(historyKey);
    const existingIndex = searchHistoryList.findIndex(
      item => item.path === path
    );
    if (existingIndex !== -1) searchHistoryList.splice(existingIndex, 1);
    if (searchHistoryList.length >= (limit ?? 0)) searchHistoryList.pop();
    searchHistoryList.unshift({ path, meta, type: HISTORY_TYPE });
    setMenuStorage(historyKey, searchHistoryList);
  }

  /** 更新存储的搜索记录：命中的历史项提到最前 */
  function updateHistory() {
    const searchHistoryList = getMenuStorage(historyKey);
    const historyIndex = searchHistoryList.findIndex(
      item => item.path === historyPath.value
    );
    if (historyIndex !== -1) {
      const [historyItem] = searchHistoryList.splice(historyIndex, 1);
      searchHistoryList.unshift(historyItem);
      setMenuStorage(historyKey, searchHistoryList);
    }
  }

  /** 拖拽改变收藏顺序 */
  function handleDrag(item: dragItem) {
    const searchCollectList = getMenuStorage(collectKey);
    const [reorderedItem] = searchCollectList.splice(item.oldIndex, 1);
    searchCollectList.splice(item.newIndex, 0, reorderedItem);
    setMenuStorage(collectKey, searchCollectList);
    historyOptions.value = hydrate([
      ...getMenuStorage(historyKey),
      ...getMenuStorage(collectKey)
    ]);
    historyPath.value = reorderedItem.path;
  }

  return {
    historyOptions,
    historyPath,
    getHistory,
    handleDelete,
    handleCollect,
    saveHistory,
    updateHistory,
    handleDrag
  };
}
