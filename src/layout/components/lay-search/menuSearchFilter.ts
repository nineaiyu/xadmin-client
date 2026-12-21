import { isAllEmpty } from "@pureadmin/utils";
import { match } from "pinyin-pro";
import { transformI18n } from "@/plugins/i18n";
import type { optionsItem } from "./types";

/** 菜单树最小结构（兼容路由菜单 menuType 与检索结果 optionsItem，避免双重断言） */
interface MenuPathNode {
  path?: string;
  meta?: {
    title?: string;
    menuPath?: string[];
  };
  children?: MenuPathNode[];
}

/** 收集菜单树叶子 path → 从根到叶的标题链 */
function collectMenuPaths(
  nodes: MenuPathNode[],
  parentTitles: string[] = [],
  lookup = new Map<string, string[]>()
): Map<string, string[]> {
  nodes.forEach(node => {
    const title = node.meta?.title;
    const titles = title ? [...parentTitles, title] : [...parentTitles];
    if (node.children?.length) {
      collectMenuPaths(node.children, titles, lookup);
    } else if (node.path) {
      lookup.set(node.path, titles);
    }
  });
  return lookup;
}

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
 * 为历史 / 收藏条目补齐当前菜单的完整路径：旧版本地存储只有 title / icon，
 * 打开面板时按 path 从当前菜单树反查 menuPath（菜单已删或已无权限则保持原样）。
 */
export function mergeMenuPath(
  items: optionsItem[],
  menus: MenuPathNode[]
): optionsItem[] {
  const lookup = collectMenuPaths(menus);
  return items.map(item => {
    if (item.meta?.menuPath?.length) return item;
    const menuPath = lookup.get(item.path);
    return menuPath?.length
      ? { ...item, meta: { ...item.meta, menuPath } }
      : item;
  });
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
