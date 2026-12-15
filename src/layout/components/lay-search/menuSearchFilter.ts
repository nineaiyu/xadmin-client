import { isAllEmpty } from "@pureadmin/utils";
import { match } from "pinyin-pro";
import { transformI18n } from "@/plugins/i18n";
import type { optionsItem } from "./types";

/** 将菜单树形结构扁平化为一维数组，用于菜单查询（无图标的叶子继承父级图标） */
export function flatMenuTree(arr: optionsItem[]) {
  const res: optionsItem[] = [];

  function deep(nodes: optionsItem[], parentIcon?: string) {
    nodes.forEach(item => {
      if (!item.children || item.children.length === 0) {
        const menuItem =
          !item.meta?.icon && parentIcon
            ? { ...item, meta: { ...item.meta, icon: parentIcon } }
            : item;
        res.push(menuItem);
      } else {
        deep(item.children, item.meta?.icon);
      }
    });
  }

  deep(arr);
  return res;
}

/**
 * 单个菜单是否命中关键词：标题子串匹配优先，中文语言下追加拼音全拼 / 首字母兜底。
 * 关键词两端空白忽略、大小写不敏感。
 */
export function matchMenuKeyword(
  menu: optionsItem,
  keyword: string,
  locale: string
): boolean {
  const needle = keyword.toLocaleLowerCase().trim();
  if (!needle) return false;
  const title = transformI18n(menu.meta?.title).toLocaleLowerCase();
  if (title.includes(needle)) return true;
  return locale === "zh" && !isAllEmpty(match(title, needle));
}
