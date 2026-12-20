/**
 * 角色表单行值归一化与提交载荷构造（纯函数，自 useRole 抽出便于单测直测）。
 *
 * 列表行 field 为 []（ListRoleSerializer 口径）；编辑态会叠加详情原文，
 * 详情口径是 {menuPk: [fieldPk]} 字典。授权树勾选回显（MenuPermissionTree
 * 的 setCheckedKeys）要的是合成键数组，这里统一归一化（键约定见 ./treeKeys.ts）。
 * field_readonly 与 field 同口径；写侧规则见 buildRoleFormSubmitPayload。
 */

import { menuFieldKey } from "@/components/ReMenuPermissionTree/utils/treeKeys";

export function roleFieldFormValue(field: unknown): Array<string | number> {
  if (Array.isArray(field)) {
    return field;
  }
  if (field && typeof field === "object") {
    const dict = field as Record<string, unknown>;
    return Object.keys(dict).flatMap(menuPk =>
      ((dict[menuPk] ?? []) as Array<string | number>).map(fieldPk =>
        menuFieldKey(menuPk, String(fieldPk))
      )
    );
  }
  return [];
}

/** 字段只读字典 `{menuPk: [fieldPk]}` 归一化为合成字段键数组（与 field 同口径） */
export function roleFieldReadonlyFormValue(
  fieldReadonly: unknown
): Array<string | number> {
  return roleFieldFormValue(fieldReadonly);
}

/** 数据权限归一化：读响应的对象数组取 pk，写请求统一为主键字符串数组 */
export function roleRulesPks(rules: unknown): string[] {
  if (!Array.isArray(rules)) return [];
  const pks: string[] = [];
  rules.forEach(item => {
    const raw =
      item && typeof item === "object" ? (item as { pk?: unknown }).pk : item;
    if (raw === undefined || raw === null || raw === "") return;
    pks.push(String(raw));
  });
  return pks;
}

export interface RolePermissionDraft {
  /** 本次弹层会话是否触碰过授权树（含可见勾选与只读标记） */
  touched: boolean;
  /** 授权树最新字段权限字典 */
  fields: Record<string, Array<string | number>> | null;
  /** 授权树最新字段只读字典 */
  readonlyFields: Record<string, Array<string | number>> | null;
}

/**
 * 角色表单提交载荷：
 * - rules 统一归一化为 DataPermission 主键字符串数组；
 * - 编辑态未触碰授权树时剔除 menu/fields/readonly_fields（后端保留原授权）；
 * - 触碰过授权树（含仅切换只读标记）时显式提交 fields 与 readonly_fields
 *   （空字典表示清空，避免旧只读残留在取消勾选的字段上）。
 */
export function buildRoleFormSubmitPayload({
  formData,
  isAdd,
  permissions
}: {
  formData: Record<string, unknown>;
  isAdd?: boolean;
  permissions: RolePermissionDraft;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...formData };
  if ("rules" in payload) {
    if (payload.rules === undefined) delete payload.rules;
    else payload.rules = roleRulesPks(payload.rules);
  }
  if (!isAdd && !permissions.touched) {
    delete payload.menu;
    delete payload.fields;
    delete payload.readonly_fields;
    return payload;
  }
  if (!permissions.touched) return payload;
  return {
    ...payload,
    fields: permissions.fields ?? {},
    readonly_fields: permissions.readonlyFields ?? {}
  };
}
