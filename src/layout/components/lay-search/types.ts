interface optionsItem {
  path: string;
  type: "history" | "collect";
  meta: {
    icon?: string;
    title?: string;
    /** 从根菜单到当前项的标题链（完整菜单路径，检索结果与收藏/历史持久化展示用） */
    menuPath?: string[];
  };
  /** 菜单树子级（查询前扁平化时使用） */
  children?: optionsItem[];
}

interface dragItem {
  oldIndex: number;
  newIndex: number;
}

interface Props {
  value: string;
  options: Array<optionsItem>;
}

export type { optionsItem, dragItem, Props };
