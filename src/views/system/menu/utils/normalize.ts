/**
 * 菜单行归一化与树装配。
 *
 * 接口行 → MenuRow 的唯一转换点：类型/父级/方法等「对象化字段」在此收敛，
 * 树装配同时补齐 depth 与后代计数（目录行展示「N 项」、删除前提示级联范围都依赖它）。
 */

import { MenuChoices } from "@/views/system/constants";
import type {
  MenuFormModel,
  MenuMeta,
  MenuModuleInfo,
  MenuModuleTrimState,
  MenuRow
} from "./types";

/** 空 meta（新建表单默认值，字段与后端 MenuMeta 对齐） */
export const EMPTY_META: MenuMeta = {
  title: "",
  icon: "",
  r_svg_name: "",
  is_show_menu: true,
  is_show_parent: false,
  is_keepalive: true,
  frame_url: "",
  frame_loading: false,
  transition_enter: "",
  transition_leave: "",
  is_hidden_tag: false,
  fixed_tag: false,
  dynamic_level: 0,
  watermark: false,
  active_path: "",
  badge: "",
  badge_type: "normal",
  query: "",
  group_name: "",
  group_rank: null
};

/** 文本字段归一：空值安全取值 + 去首尾空白（提交前统一收敛） */
function normalizedText(value: unknown): string {
  return String(value ?? "").trim();
}

/** 对象化字段取标量（`{value,label}` → value，兼容裸值） */
function scalar(value: unknown): unknown {
  if (value && typeof value === "object" && "value" in (value as object)) {
    return (value as { value?: unknown }).value;
  }
  return value;
}

/** 关联字段取 pk（`{pk,...}` → pk，兼容裸 pk） */
function pkOf(value: unknown): number | string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object") {
    const pk = (value as { pk?: number | string }).pk;
    return pk === undefined || pk === null ? null : pk;
  }
  return value as number | string;
}

/** 接口 module 字段归一（缺省/非法形态一律 null，兼容旧响应） */
function normalizeModule(value: unknown): MenuModuleInfo | null {
  if (!value || typeof value !== "object") return null;
  const source = value as Record<string, unknown>;
  const id = normalizedText(source.id);
  if (!id) return null;
  const enabled = source.enabled !== false;
  const desiredEnabled =
    source.desired_enabled === undefined
      ? enabled
      : source.desired_enabled !== false;
  return {
    id,
    label: normalizedText(source.label) || id,
    enabled,
    desiredEnabled
  };
}

/** 模块裁剪展示态：已停用 / 待重启停用 / 待重启启用 / 正常 */
export function moduleTrimState(
  module: MenuModuleInfo | null | undefined
): MenuModuleTrimState {
  if (!module) return "enabled";
  if (!module.enabled && !module.desiredEnabled) return "disabled";
  if (module.enabled && !module.desiredEnabled) return "pending-disable";
  if (!module.enabled && module.desiredEnabled) return "pending-enable";
  return "enabled";
}

/** 接口行 → 归一化菜单行（不含树结构，children 由 buildMenuTree 填充） */
export function normalizeMenuRow(raw: Record<string, unknown>): MenuRow {
  const sourceMeta = (raw.meta ?? {}) as Partial<MenuMeta>;
  // 历史行缺失的 meta 键保持缺失：保存时不再静默写入新默认值（缺省值只用于新建表单）
  const meta: Partial<MenuMeta> = { ...sourceMeta };
  if (sourceMeta.title !== undefined)
    meta.title = String(sourceMeta.title ?? "");
  if (sourceMeta.icon !== undefined) meta.icon = String(sourceMeta.icon ?? "");
  if (sourceMeta.watermark !== undefined)
    meta.watermark = Boolean(sourceMeta.watermark);
  if (sourceMeta.active_path !== undefined)
    meta.active_path = String(sourceMeta.active_path ?? "");
  if (sourceMeta.badge !== undefined)
    meta.badge = String(sourceMeta.badge ?? "");
  // 详情接口对 choices 字段下发 {value,label} 对象（与 menu_type/method 同形）
  if (sourceMeta.badge_type !== undefined)
    meta.badge_type = String(scalar(sourceMeta.badge_type) ?? "normal");
  if (sourceMeta.query !== undefined)
    meta.query = String(sourceMeta.query ?? "");
  if (sourceMeta.group_name !== undefined)
    meta.group_name = String(sourceMeta.group_name ?? "");
  if (sourceMeta.group_rank !== undefined)
    meta.group_rank =
      sourceMeta.group_rank === null ? null : Number(sourceMeta.group_rank);

  const modelPks = Array.isArray(raw.model)
    ? (raw.model as unknown[])
        .map(item => String(pkOf(item) ?? ""))
        .filter(Boolean)
    : [];
  return {
    pk: raw.pk as number | string,
    parent: pkOf(raw.parent),
    menuType: Number(scalar(raw.menu_type) ?? MenuChoices.DIRECTORY),
    name: String(raw.name ?? ""),
    path: String(raw.path ?? ""),
    component: String(raw.component ?? ""),
    method: String(scalar(raw.method) ?? ""),
    rank: Number(raw.rank ?? 0),
    isActive: raw.is_active !== false,
    modelPks,
    module: normalizeModule(raw.module),
    // 历史行 meta 允许键缺失（保存不回填默认值），缺失键由消费侧按空值兜底
    meta: meta as MenuMeta,
    raw,
    children: [],
    depth: 1,
    directCount: 0,
    descendantCount: 0,
    inactiveDescendantCount: 0
  };
}

/** 归一化行 + 树装配：按 rank 排序、补 depth 与后代计数（含停用后代数） */
export function buildMenuTree(rows: MenuRow[]): MenuRow[] {
  // 幂等：同一批行对象可被重复装配（测试与派生数据源会多次调用同一数组）
  rows.forEach(row => {
    row.children = [];
    row.depth = 1;
    row.directCount = 0;
    row.descendantCount = 0;
    row.inactiveDescendantCount = 0;
  });
  const index = new Map<string, MenuRow>();
  rows.forEach(row => index.set(String(row.pk), row));

  const roots: MenuRow[] = [];
  rows.forEach(row => {
    const parent = row.parent === null ? null : index.get(String(row.parent));
    if (parent && parent !== row && !isDescendantOf(parent, row, index)) {
      parent.children.push(row);
    } else {
      // 父级不可见/成环（脏数据）时按根节点处理，避免整棵子树丢失
      roots.push(row);
    }
  });

  const visited = new Set<string>();
  const visit = (node: MenuRow, depth: number, path: Set<string>) => {
    const key = String(node.pk);
    if (path.has(key) || visited.has(key)) return;
    visited.add(key);
    path.add(key);
    node.depth = depth;
    node.children.sort(
      (a, b) => a.rank - b.rank || String(a.pk).localeCompare(String(b.pk))
    );
    node.directCount = node.children.length;
    let descendants = 0;
    let inactive = 0;
    node.children.forEach(child => {
      visit(child, depth + 1, path);
      descendants += 1 + child.descendantCount;
      inactive += (child.isActive ? 0 : 1) + child.inactiveDescendantCount;
    });
    node.descendantCount = descendants;
    node.inactiveDescendantCount = inactive;
    path.delete(key);
  };
  roots.forEach(root => visit(root, 1, new Set()));
  return roots.sort(
    (a, b) => a.rank - b.rank || String(a.pk).localeCompare(String(b.pk))
  );
}

/** parent 是否位于 node 的子树内（拖拽/表单上级节点校验用） */
function isDescendantOf(
  parent: MenuRow,
  node: MenuRow,
  index: Map<string, MenuRow>
): boolean {
  let cursor: MenuRow | undefined = parent;
  const visited = new Set<string>();
  while (cursor) {
    const key = String(cursor.pk);
    if (visited.has(key)) return true;
    visited.add(key);
    if (key === String(node.pk)) return true;
    cursor =
      cursor.parent === null ? undefined : index.get(String(cursor.parent));
  }
  return false;
}

/** 扁平化树（前序遍历），返回同一批行对象 */
export function flattenMenuTree(rows: MenuRow[]): MenuRow[] {
  const out: MenuRow[] = [];
  const walk = (list: MenuRow[]) => {
    list.forEach(row => {
      out.push(row);
      if (row.children.length) walk(row.children);
    });
  };
  walk(rows);
  return out;
}

/** pk → 行索引（包含 parent 引用，便于局部更新与祖先检索） */
export function buildRowIndex(rows: MenuRow[]): {
  byPk: Map<string, MenuRow>;
  byParent: Map<string, MenuRow[]>;
} {
  const byPk = new Map<string, MenuRow>();
  const byParent = new Map<string, MenuRow[]>();
  flattenMenuTree(rows).forEach(row => {
    byPk.set(String(row.pk), row);
    const key = row.parent === null ? "" : String(row.parent);
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(row);
  });
  return { byPk, byParent };
}

/** 祖先链（自身 → 父 → 根），用于面包屑与上级节点展示 */
export function ancestorChain(
  row: MenuRow,
  byPk: Map<string, MenuRow>
): MenuRow[] {
  const chain: MenuRow[] = [row];
  let cursor = row;
  const visited = new Set<string>([String(row.pk)]);
  while (cursor.parent !== null) {
    const parent = byPk.get(String(cursor.parent));
    if (!parent || visited.has(String(parent.pk))) break;
    visited.add(String(parent.pk));
    chain.push(parent);
    cursor = parent;
  }
  return chain;
}

/** 行 → 抽屉表单模型 */
export function toFormModel(row: MenuRow): MenuFormModel {
  return {
    pk: row.pk,
    menuType: row.menuType,
    parent: row.parent ?? "",
    title: row.meta.title,
    icon: row.meta.icon,
    name: row.name,
    path: row.path,
    component: row.component,
    method: row.method,
    model: [...row.modelPks],
    rank: row.rank,
    isActive: row.isActive,
    meta: { ...row.meta }
  };
}

/** 新建表单模型（默认值按「父级类型」推断：目录下加菜单、菜单下加权限点） */
export function emptyFormModel(
  parent: MenuRow | null,
  menuType: number
): MenuFormModel {
  return {
    pk: undefined,
    menuType,
    parent: parent?.pk ?? "",
    title: "",
    icon: "",
    name: "",
    path: "",
    component: "",
    method: "",
    model: [],
    rank: 0,
    isActive: true,
    meta: { ...EMPTY_META }
  };
}

/**
 * 抽屉表单模型 → 接口载荷（meta 整体下发，类型无关字段清空）。
 *
 * 历史行缺失的 meta 键不再补默认值：只回写表单里实际存在（或用户新填）的键，
 * 新建记录仍按 EMPTY_META 全量下发。字段权限/服务端默认由后端补齐，前端不替它决定。
 */
export function toPayload(model: MenuFormModel): Record<string, unknown> {
  const isPermission = model.menuType === MenuChoices.PERMISSION;
  const isMenu = model.menuType === MenuChoices.MENU;
  const source = { ...model.meta } as Record<string, unknown>;
  const meta: Record<string, unknown> = { ...source };
  const assign = (key: keyof MenuMeta, value: unknown) => {
    if (source[key] !== undefined) meta[key] = value;
  };
  assign("title", model.title);
  assign("icon", model.icon);
  // 目录/权限点不承载标签页与外链语义，清空避免脏值
  assign("transition_enter", isMenu ? model.meta.transition_enter : "");
  assign("transition_leave", isMenu ? model.meta.transition_leave : "");
  assign("frame_url", model.meta.frame_url);
  assign("frame_loading", Boolean(model.meta.frame_loading));
  assign("watermark", Boolean(model.meta.watermark));
  // 高亮路径与查询参数只在可导航的页面菜单上生效（目录点击只展开、权限点无路由）
  assign("active_path", isMenu ? normalizedText(model.meta.active_path) : "");
  assign("query", isMenu ? normalizedText(model.meta.query) : "");
  assign("badge", normalizedText(model.meta.badge));
  assign("group_name", normalizedText(model.meta.group_name));
  assign("group_rank", model.meta.group_rank ?? null);
  return {
    menu_type: model.menuType,
    parent: model.parent === "" ? null : model.parent,
    name: model.name,
    path: model.path,
    component: model.component || null,
    method: isPermission ? model.method || null : null,
    model: isPermission ? [...model.model] : [],
    rank: model.rank,
    is_active: model.isActive,
    meta
  };
}

/** 类型对应的 el-tag 语义色 */
export function menuTypeTagType(
  menuType: number
): "primary" | "success" | "info" {
  if (menuType === MenuChoices.DIRECTORY) return "info";
  if (menuType === MenuChoices.MENU) return "primary";
  return "success";
}

/**
 * 新增子级时按父级推断节点类型：无父级 = 目录，目录下 = 菜单，其余（菜单/权限点下）= 权限点。
 * （自 useMenuDrawer 抽出的纯函数，便于单测直测。）
 */
export function inferType(parent: MenuRow | null): number {
  if (!parent) return MenuChoices.DIRECTORY;
  if (parent.menuType === MenuChoices.DIRECTORY) return MenuChoices.MENU;
  if (parent.menuType === MenuChoices.MENU) return MenuChoices.PERMISSION;
  return MenuChoices.PERMISSION;
}

/** 行次要信息：权限点展示「方法 + 接口路径」，其余展示路由地址 */
export function rowPathText(row: MenuRow): string {
  if (row.menuType === MenuChoices.PERMISSION) {
    return row.method ? `${row.method} ${row.path}` : row.path;
  }
  return row.path;
}
