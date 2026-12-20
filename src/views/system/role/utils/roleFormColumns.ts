import { h } from "vue";
import type { Ref } from "vue";
import type { BaseApi } from "@/api/base";
import type { RecordType } from "plus-pro-components";
import type { PermissionTreeNode } from "@/components/ReMenuPermissionTree/utils/permissionTree";
import { customRolePermissionOptions } from "@/views/system/hooks";
import RoleForm from "../components/RoleForm.vue";

type RoleApiLike = Partial<BaseApi>;
type RoleAuth = Record<string, boolean | undefined>;

type RoleFormChangePayload = {
  fields: Record<string, string[]>;
  menu: Array<string | number>;
  readonly_fields: Record<string, string[]>;
};

type RoleRulesColumn = {
  _column?: { choices?: Array<Record<string, unknown>> } | undefined;
  fieldProps?: Record<string, unknown>;
  options?: unknown;
  [key: string]: unknown;
};

/**
 * 角色表单「数据权限」列：选项与用户/部门授权弹层同源
 * （后端元数据 choices → customRolePermissionOptions），值归一化为主键字符串。
 */
export function applyRoleRulesColumn<T extends RoleRulesColumn>(column: T): T {
  const target: RoleRulesColumn = column;
  const rawProps =
    target.fieldProps && typeof target.fieldProps === "object"
      ? target.fieldProps
      : {};
  const fieldProps: Record<string, unknown> = {
    ...rawProps,
    multiple: true,
    filterable: true
  };
  delete fieldProps.valueKey;
  target["valueType"] = "select";
  target["fieldProps"] = fieldProps;
  const choices = target._column?.choices ?? [];
  target["options"] = customRolePermissionOptions(
    choices as Array<{
      pk?: string | number;
      name?: string;
      code?: string;
      get_mode_type_display?: string;
    }>
  ).map(option => ({
    ...option,
    value:
      (option.value as { pk?: string | number } | undefined)?.pk ?? option.value
  }));
  return column;
}

/** 角色授权树表单列（隐藏的 menu 列承接勾选结果，勾选树由 RoleForm 渲染） */
export function createRoleMenuColumnResolver({
  api,
  auth,
  menuTreeData,
  onTreeChange
}: {
  api: RoleApiLike;
  auth: RoleAuth;
  menuTreeData: Ref<PermissionTreeNode[]>;
  onTreeChange: (payload: RoleFormChangePayload) => void;
}) {
  return ({
    column,
    formValue
  }: {
    column: Record<string, unknown>;
    formValue?: Ref<RecordType>;
  }) => {
    column["fieldProps"] = {};
    column["renderField"] = (
      value: unknown,
      onChange: (val: unknown) => void
    ) => {
      return h(RoleForm, {
        api,
        auth,
        pk: formValue?.value?.pk,
        modelValue: value as Array<string | number>,
        field: formValue?.value?.field,
        fieldReadonly: formValue?.value?.field_readonly,
        menuTreeData,
        onChange: (payload: RoleFormChangePayload) => {
          if (formValue?.value) formValue.value.fields = payload.fields;
          onTreeChange(payload);
          onChange(payload.menu);
        }
      });
    };
    return column;
  };
}
