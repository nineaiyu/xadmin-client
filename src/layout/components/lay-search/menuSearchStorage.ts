import { getConfig, responsiveStorageNameSpace } from "@/config";
import { storageLocal } from "@pureadmin/utils";
import type { optionsItem } from "./types";

export const HISTORY_TYPE = "history";
export const COLLECT_TYPE = "collect";

// 键必须在使用时求值：模块加载早于平台配置拉取，模块级求值会拿到未注入的命名空间
/** 搜索历史存储键（与其它本地偏好同用部署命名空间：同源多套部署互不污染） */
export const menuHistoryKey = () =>
  `${responsiveStorageNameSpace()}menu-search-history`;
/** 收藏存储键（同上） */
export const menuCollectKey = () =>
  `${responsiveStorageNameSpace()}menu-search-collect`;
/** 历史条数上限（平台 `MenuSearchHistory`） */
export const menuHistoryLimit = () => getConfig().MenuSearchHistory;

export const getMenuStorage = (key: string) =>
  storageLocal().getItem<optionsItem[]>(key) || [];

export const setMenuStorage = (key: string, value: optionsItem[]) =>
  storageLocal().setItem(key, value);
