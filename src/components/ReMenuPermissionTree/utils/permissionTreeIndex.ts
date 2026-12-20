/**
 * 角色授权树的节点模型与树索引（纯逻辑，无副作用）。
 *
 * 职责：节点类型 / 状态类型定义、节点稳定键与类型判定、树索引构建（父链、子集、
 * 分类总数）与真实菜单祖先 / 后代遍历。勾选集合的联动、统计、提交载荷拆分见
 * ./permissionTree（在其基础上计算）。
 *
 * 合成键约定（字段分组 `+{fieldPk}`、字段叶子 `{menuPk}+{fieldPk}`）见 ./treeKeys：
 * 合成节点不参与菜单父子联动，也不计入菜单状态统计；联动只在真实菜单节点
 * （目录/菜单/权限点）之间传播。
 */

import { isSyntheticKey, parseMenuFieldKey } from "./treeKeys";

/** 菜单类型（与后端 Menu.MenuChoices 对齐） */
export const MenuTypeValue = {
  DIRECTORY: 0,
  MENU: 1,
  PERMISSION: 2
} as const;

/** 授权树节点：真实菜单节点 + 注入的模型字段合成节点 */
export interface PermissionTreeNode {
  pk?: string | number;
  name?: string;
  path?: string;
  method?: string | null;
  menu_type?: { value?: number } | number | null;
  label?: string;
  model?: unknown[];
  children?: PermissionTreeNode[];
  meta?: { title?: string; icon?: string } | null;
  /** 后端字段按原样保留 */
  [key: string]: unknown;
}

export type PermissionNodeKind =
  "directory" | "menu" | "permission" | "fieldGroup" | "field";

export type PermissionNodeStatus = "checked" | "partial" | "unchecked";

export interface PermissionTreeIndex {
  /** 真实菜单节点键（深度优先先序：任一节点都排在其后代之前） */
  menuKeys: string[];
  /** 字段分组节点键（`+{fieldPk}`） */
  fieldGroupKeys: string[];
  /** 字段叶子节点键（`{menuPk}+{fieldPk}`） */
  fieldKeys: string[];
  /** 全部节点（含合成节点） */
  nodeMap: Map<string, PermissionTreeNode>;
  /** 真实菜单子节点（不含合成节点） */
  childrenMap: Map<string, string[]>;
  /** 真实菜单父节点 */
  parentMap: Map<string, string>;
  /** 分类总数：目录/菜单/权限点/字段 */
  counts: {
    directory: number;
    menu: number;
    permission: number;
    field: number;
  };
}

export interface PermissionSelectionStats {
  /** 已选真实菜单节点总数 */
  checked: number;
  /** 真实菜单节点总数 */
  total: number;
  directory: { checked: number; total: number };
  menu: { checked: number; total: number };
  permission: { checked: number; total: number };
  field: { checked: number; total: number };
  /** 部分选中的节点数（存在未选子级） */
  partial: number;
}

export interface PermissionSubmitPayload {
  /** 真实菜单父键（目录/菜单/权限点 pk） */
  menu: string[];
  /** 字段权限：`{菜单pk: [字段pk]}` */
  fields: Record<string, string[]>;
  /** 字段只读标记：`{菜单pk: [字段pk]}`（仅含已勾选字段；缺省兼容旧载荷） */
  readonly_fields?: Record<string, string[]>;
}

/** 节点稳定键（el-tree 的 node-key） */
export function nodeKey(node: PermissionTreeNode): string {
  return node?.pk === undefined || node?.pk === null ? "" : String(node.pk);
}

/** 菜单类型值（兼容 `{value,label}` 字典形态与裸数字） */
export function menuTypeValue(node: PermissionTreeNode): number | null {
  const raw = node?.menu_type;
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return raw;
  if (typeof raw === "object") {
    const value = (raw as { value?: unknown }).value;
    return typeof value === "number" ? value : null;
  }
  return null;
}

/** 节点类型：合成键优先判定，其余按 menu_type 归类 */
export function nodeKind(node: PermissionTreeNode): PermissionNodeKind {
  const key = nodeKey(node);
  if (parseMenuFieldKey(key)) return "field";
  if (isSyntheticKey(key)) return "fieldGroup";
  const type = menuTypeValue(node);
  if (type === MenuTypeValue.DIRECTORY) return "directory";
  if (type === MenuTypeValue.MENU) return "menu";
  return "permission";
}

/** 是否为真实菜单节点（目录/菜单/权限点） */
export function isMenuNode(node: PermissionTreeNode): boolean {
  return !isSyntheticKey(nodeKey(node));
}

/** 构建树索引（含父链、子集与分类总数） */
export function buildPermissionTreeIndex(
  treeData: PermissionTreeNode[]
): PermissionTreeIndex {
  const index: PermissionTreeIndex = {
    menuKeys: [],
    fieldGroupKeys: [],
    fieldKeys: [],
    nodeMap: new Map(),
    childrenMap: new Map(),
    parentMap: new Map(),
    counts: { directory: 0, menu: 0, permission: 0, field: 0 }
  };

  const walk = (nodes: PermissionTreeNode[], parentKey: string | null) => {
    nodes.forEach(node => {
      const key = nodeKey(node);
      if (!key) return;
      index.nodeMap.set(key, node);
      const kind = nodeKind(node);
      let childParent = parentKey;
      if (kind === "field") {
        index.fieldKeys.push(key);
        childParent = null;
      } else if (kind === "fieldGroup") {
        index.fieldGroupKeys.push(key);
        childParent = null;
      } else {
        index.menuKeys.push(key);
        index.counts[kind] += 1;
        childParent = key;
        if (parentKey) {
          index.parentMap.set(key, parentKey);
          const siblings = index.childrenMap.get(parentKey);
          if (siblings) siblings.push(key);
          else index.childrenMap.set(parentKey, [key]);
        }
      }
      if (node.children?.length) walk(node.children, childParent);
    });
  };

  walk(treeData ?? [], null);
  index.counts.field = index.fieldKeys.length;
  return index;
}

/** 节点的真实菜单后代（含自身） */
export function menuDescendants(
  index: PermissionTreeIndex,
  key: string
): string[] {
  const result: string[] = [];
  const stack = [key];
  while (stack.length) {
    const current = stack.pop() as string;
    result.push(current);
    (index.childrenMap.get(current) ?? []).forEach(child => stack.push(child));
  }
  return result;
}

/** 节点的真实菜单祖先（由近及远） */
export function menuAncestors(
  index: PermissionTreeIndex,
  key: string
): string[] {
  const result: string[] = [];
  let parent = index.parentMap.get(key);
  while (parent) {
    result.push(parent);
    parent = index.parentMap.get(parent);
  }
  return result;
}
