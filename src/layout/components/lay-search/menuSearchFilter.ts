import { isAllEmpty } from "@pureadmin/utils";
import { match } from "pinyin-pro";
import { transformI18n } from "@/plugins/i18n";
import type { optionsItem } from "./types";

/**
 * 将菜单树形结构扁平化为一维数组，用于菜单查询：
 * 无图标的叶子继承父级图标，meta.menuPath 记录从根到叶的标题链（展示完整菜单路径）。
 */
export function flatMenuTree(arr: optionsItem[]) {
  const res: optionsItem[] = [];

  function deep(
    nodes: optionsItem[],
    parentIcon?: string,
    parentTitles: string[] = []
  ) {
    nodes.forEach(item => {
      const title = item.meta?.title;
      const titles = title ? [...parentTitles, title] : [...parentTitles];
      if (!item.children || item.children.length === 0) {
        const menuItem = {
          ...item,
          meta: {
            ...item.meta,
            ...(!item.meta?.icon && parentIcon ? { icon: parentIcon } : {}),
            menuPath: titles
          }
        };
        res.push(menuItem);
      } else {
        deep(item.children, item.meta?.icon, titles);
      }
    });
  }

  deep(arr);
  return res;
}

/** 把 meta.menuPath 的标题链翻译后拼成面包屑文本（如「系统管理 / 开发工具 / 模块管理」） */
export function formatMenuPath(item: Pick<optionsItem, "meta">): string {
  return (item.meta?.menuPath ?? [])
    .map(title => transformI18n(title))
    .filter(Boolean)
    .join(" / ");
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
