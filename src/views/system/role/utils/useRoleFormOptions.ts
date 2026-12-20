import { ref, shallowRef } from "vue";
import { getKeyList } from "@pureadmin/utils";
import type { roleApi } from "@/api/identity/role";
import type { RePlusPageProps } from "@/components/RePlusPage";
import type { PermissionTreeNode } from "@/components/ReMenuPermissionTree/utils/permissionTree";
import type { RecordType } from "plus-pro-components";
import type { Ref } from "vue";
import { dialogSize } from "@/components/ReDialog/size";
import {
  buildRoleFormSubmitPayload,
  roleFieldFormValue,
  roleRulesPks
} from "./roleFormValues";
import {
  applyRoleRulesColumn,
  createRoleMenuColumnResolver
} from "./roleFormColumns";

type RoleApiLike = Partial<typeof roleApi>;
type RoleAuth = Record<string, boolean | undefined>;

/**
 * 角色新增/编辑弹层装配（数据权限 + 授权树 + 字段只读）。
 * 自 useRole 拆出：行值归一化见 roleFormValues.ts，列解析见 roleFormColumns.ts。
 */
export function useRoleFormOptions({
  api,
  auth,
  menuTreeData
}: {
  api: RoleApiLike;
  auth: RoleAuth;
  menuTreeData: Ref<PermissionTreeNode[]>;
}) {
  /**
   * 本次弹层是否触碰过授权树：未触碰时 menu/fields/readonly_fields 一律不提交
   * （后端「未提交键不覆盖」），触碰后 fields/readonly_fields 的 `{}` 才表示显式清空。
   */
  const permissionsTouched = ref(false);
  /** 授权树最新的字段权限字典（树是唯一事实源，不依赖隐藏表单列是否被同步） */
  const permissionsFields = ref<Record<string, Array<string | number>> | null>(
    null
  );
  /** 授权树最新的字段只读字典（仅含已勾选字段） */
  const permissionsReadonlyFields = ref<Record<
    string,
    Array<string | number>
  > | null>(null);

  const addOrEditOptions = shallowRef<RePlusPageProps["addOrEditOptions"]>({
    props: {
      // 弹层打开时重置（row 解析器每次打开只求值一次）
      beforeSubmit: ({ formData, formOptions }) =>
        buildRoleFormSubmitPayload({
          formData,
          isAdd: formOptions.isAdd,
          permissions: {
            touched: permissionsTouched.value,
            fields: permissionsFields.value,
            readonlyFields: permissionsReadonlyFields.value
          }
        }) as RecordType,
      row: {
        field: ({ rawRow }: { rawRow?: RecordType }) => {
          permissionsTouched.value = false;
          permissionsFields.value = null;
          permissionsReadonlyFields.value = null;
          return roleFieldFormValue(rawRow?.field);
        },
        menu: ({ rawRow }: { rawRow?: RecordType }) => {
          return getKeyList(rawRow?.menu ?? [], "pk") ?? [];
        },
        fields: ({ rawRow }: { rawRow?: RecordType }) => {
          // 后端 fields 必填：新增态即使未勾选字段也要带上空字典；
          // 编辑态未触碰授权树时由 beforeSubmit 剔除该键（保留原授权）
          return rawRow?.fields ?? {};
        },
        rules: ({ rawRow }: { rawRow?: RecordType }) =>
          rawRow?.rules === undefined ? undefined : roleRulesPks(rawRow.rules)
      },
      columns: {
        fields: ({ column }) => {
          column["hideInForm"] = true;
          return column;
        },
        readonly_fields: ({ column }) => {
          column["hideInForm"] = true;
          return column;
        },
        rules: ({ column }) => applyRoleRulesColumn(column),
        menu: createRoleMenuColumnResolver({
          api,
          auth,
          menuTreeData,
          onTreeChange: payload => {
            // 授权树只在用户操作后回调（回显不触发）：标记后 menu/fields 才随表单提交
            permissionsTouched.value = true;
            permissionsFields.value = payload.fields;
            permissionsReadonlyFields.value = payload.readonly_fields;
          }
        })
      },
      dialogDrawerOptions: {
        // 授权树节点含类型标签 / 权限码 / 状态标识，宽度不足会被裁剪
        width: dialogSize("xxl")
      }
    }
  });

  return {
    addOrEditOptions
  };
}
