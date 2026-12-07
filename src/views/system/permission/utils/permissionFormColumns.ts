import { getKeyList } from "@pureadmin/utils";
import type { Ref } from "vue";
import type { FieldLookupItem } from "../components/utils/types";
import type { MenuScopeRow } from "../components/utils/menuScope";
import {
  createMenuColumn,
  createModeColumn,
  createRulesColumn,
  hideInForm,
  type LookupRows,
  type PermissionColumnCtx
} from "./permissionColumnHandlers";

/**
 * 数据权限表单列装配（自 usePermissionFormOptions 拆出）：生效范围全量菜单树、
 * 且/或模式选择（联动规则条数）与规则编辑器（字段/值/匹配符候选注入 +
 * 试算面板上下文）。行值映射（menu / rules）同在此提供。
 * 列处理器本体见 permissionColumnHandlers.ts，本文件只做依赖注入与键位声明。
 */
export function buildPermissionFormColumns({
  fieldLookupsData,
  fieldLookupsRole,
  valuesData,
  matchTexts,
  menuRows,
  menuContextOptions
}: {
  fieldLookupsData: LookupRows;
  fieldLookupsRole: LookupRows;
  valuesData: Ref<FieldLookupItem[]>;
  matchTexts: Ref<Record<string, string>>;
  menuRows: Ref<MenuScopeRow[]>;
  menuContextOptions: Ref<{ value: string; label: string }[]>;
}) {
  return {
    row: {
      menu: ({ rawRow }: PermissionColumnCtx) =>
        getKeyList(rawRow?.menu ?? [], "pk") ?? [],
      rules: ({ rawRow }: PermissionColumnCtx) => rawRow?.rules ?? []
    },
    columns: {
      pk: hideInForm,
      // 统计列只在列表展示（后端列表 action 注解带出），不参与新增/编辑表单
      rule_count: hideInForm,
      menu_count: hideInForm,
      user_count: hideInForm,
      dept_count: hideInForm,
      menu: createMenuColumn(menuRows),
      mode_type: createModeColumn(),
      rules: createRulesColumn({
        fieldLookupsData,
        fieldLookupsRole,
        valuesData,
        matchTexts,
        menuContextOptions
      })
    }
  };
}
