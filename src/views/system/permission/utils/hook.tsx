import { shallowRef, type ComputedRef } from "vue";
import { dataPermissionApi } from "@/api/system/permission";
import { defineListPage, type OperationProps } from "@/components/RePlusPage";
import { usePermissionLookups } from "./usePermissionLookups";
import { usePermissionLookupGuard } from "./usePermissionLookupGuard";
import { usePermissionFormOptions } from "./usePermissionFormOptions";
import { usePermissionTrialAction } from "./usePermissionTrialAction";
import {
  formatPermissionDetailColumns,
  formatPermissionListColumns
} from "./permissionListColumns";

export function useDataPermission() {
  // 注册表数据源：规则字段/值选项/匹配符文案/菜单行
  const lookups = usePermissionLookups();
  let lookupAlert: ComputedRef<string> | undefined;

  const page = defineListPage({
    api: dataPermissionApi,
    localeName: "systemPermission",
    columns: ({ t, columns }) => formatPermissionListColumns(t, columns),
    formOptions: ({ auth }) => {
      // 依赖不可用时禁用新增/编辑并给出可读原因（缺权限点 / 加载失败）
      lookupAlert = usePermissionLookupGuard(lookups, auth).lookupAlert;
      // 新增/编辑弹层：生效范围树 + 模式选择 + 规则编辑器
      return usePermissionFormOptions({ ...lookups }).addOrEditOptions;
    },
    buttons: () => {
      const { trialButton } = usePermissionTrialAction(lookups);

      return {
        operationButtonsProps: shallowRef<OperationProps>({
          width: 180,
          buttons: [trialButton, { code: "detail", show: false }]
        })
      };
    }
  });

  return {
    ...page,
    detailColumnsFormat: formatPermissionDetailColumns,
    lookupAlert
  };
}
