import { ref } from "vue";
import { describe, expect, it } from "vitest";
import type { RecordType } from "plus-pro-components";

import type { TreeResult } from "@/utils/tree";
import type { FieldLookupItem } from "../components/utils/types";
import type { MenuScopeRow } from "../components/utils/menuScope";
import { buildPermissionFormColumns } from "./permissionFormColumns";

/**
 * 数据权限表单列解析器守护：`pk` 与统计列（rule_count/menu_count/user_count/
 * dept_count）在后端是只读列，框架按 `read_only` 过滤后不会把它们装进表单列集合，
 * 解析器因此拿不到 `column`——必须按「本列不参与表单」返回空值，不能直接改 undefined。
 */
type BuildParams = Parameters<typeof buildPermissionFormColumns>[0];

function build(overrides: Partial<BuildParams> = {}) {
  return buildPermissionFormColumns({
    fieldLookupsData: ref<TreeResult<RecordType>[]>([]),
    fieldLookupsRole: ref<TreeResult<RecordType>[]>([]),
    valuesData: ref<FieldLookupItem[]>([]),
    matchTexts: ref<Record<string, string>>({}),
    menuRows: ref<MenuScopeRow[]>([]),
    menuContextOptions: ref<{ value: string; label: string }[]>([]),
    ...overrides
  });
}

const HIDDEN_KEYS = [
  "pk",
  "rule_count",
  "menu_count",
  "user_count",
  "dept_count"
] as const;

describe("数据权限表单列装配", () => {
  it("只读列不在表单列集合时：解析器返回空值且不抛错", () => {
    const { columns } = build();
    HIDDEN_KEYS.forEach(key => {
      expect(columns[key]({})).toBeUndefined();
    });
  });

  it("列存在时标记 hideInForm 并保持原列引用", () => {
    const { columns } = build();
    const column: Record<string, unknown> = { prop: "pk" };
    expect(columns.pk({ column })).toBe(column);
    expect(column["hideInForm"]).toBe(true);
  });

  it("生效范围列改用菜单树选择器：清理元数据透传的输入框 props", () => {
    const { columns } = build();
    const column: Record<string, unknown> = {
      prop: "menu",
      fieldProps: { maxlength: undefined, showWordLimit: true, multiple: true }
    };
    expect(columns.menu({ column })).toBe(column);
    // 多根节点的 ScopeSelect 继承不了这些非 prop 属性（Vue 告警），故必须清空
    expect(column["fieldProps"]).toEqual({});
    expect(typeof column["renderField"]).toBe("function");
  });

  it("且或模式与规则编辑器列缺失时同样跳过", () => {
    const { columns } = build();
    expect(columns.mode_type({})).toBeUndefined();
    expect(columns.rules({})).toBeUndefined();
  });

  it("行值映射：生效范围取菜单 pk、规则取行内规则数组", () => {
    const { row } = build();
    expect(row.menu({ rawRow: { menu: [{ pk: "1" }, { pk: "2" }] } })).toEqual([
      "1",
      "2"
    ]);
    expect(row.menu({ rawRow: {} })).toEqual([]);
    expect(row.rules({ rawRow: { rules: [{ field: "a" }] } })).toEqual([
      { field: "a" }
    ]);
    expect(row.rules({ rawRow: {} })).toEqual([]);
  });

  it("自定义 renderField 透传列级 disabled（只读弹层控件不可交互）", () => {
    const { columns } = build();
    const handlers = {
      menu: columns.menu,
      mode_type: columns.mode_type,
      rules: columns.rules
    };
    type Key = keyof typeof handlers;
    const renderOf = (key: Key, ctx: Record<string, unknown>) => {
      const column: Record<string, unknown> = { prop: key };
      const keep = (handlers[key] as (ctx: Record<string, unknown>) => unknown)(
        {
          ...ctx,
          column
        }
      );
      expect(keep).toBe(column);
      return column["renderField"] as (
        value: unknown,
        onChange: (value: unknown) => void,
        props?: { fieldProps?: unknown }
      ) => { props?: Record<string, unknown> };
    };
    const valueOf = (key: Key) =>
      key === "menu" ? [] : key === "rules" ? [] : 0;

    const props = { fieldProps: { disabled: true } };
    (["menu", "mode_type", "rules"] as Key[]).forEach(key => {
      const vnode = renderOf(key, {
        column: { prop: key },
        formValue: ref<RecordType>({})
      })(valueOf(key), () => undefined, props);
      expect(vnode.props?.disabled).toBe(true);
    });

    // 未声明列级 disabled 时保持可编辑
    (["menu", "mode_type", "rules"] as Key[]).forEach(key => {
      const vnode = renderOf(key, {
        column: { prop: key },
        formValue: ref<RecordType>({})
      })(valueOf(key), () => undefined);
      expect(vnode.props?.disabled).toBe(false);
    });
  });
});

describe("数据权限表单列装配契约", () => {
  it("返回面键集与顺序固定", () => {
    const { columns, row } = build();
    expect(Object.keys(columns)).toEqual([
      "pk",
      "rule_count",
      "menu_count",
      "user_count",
      "dept_count",
      "menu",
      "mode_type",
      "rules"
    ]);
    expect(Object.keys(row)).toEqual(["menu", "rules"]);
  });

  it("生效范围列：接管渲染，数组值直传、非数组归一为空数组", () => {
    const menuRows = ref<MenuScopeRow[]>([]);
    const { columns } = build({ menuRows });
    const column: Record<string, unknown> = {
      prop: "menu",
      renderField: () => "metadata",
      fieldProps: { multiple: true }
    };
    const onChange = (): void => undefined;

    columns.menu({ column, formValue: ref<RecordType>({}) });

    expect(column["fieldProps"]).toEqual({});
    expect(column["hasLabel"]).toBe(true);
    const render = column["renderField"] as (
      value: unknown,
      onChange: (value: unknown) => void
    ) => { props: Record<string, unknown> };
    const filled = render(["1", "2"], onChange);
    expect(filled.props.rows).toBe(menuRows);
    expect(filled.props.modelValue).toEqual(["1", "2"]);
    expect(filled.props["onUpdate:modelValue"]).toBe(onChange);
    const empty = render("not-array", onChange);
    expect(empty.props.modelValue).toEqual([]);
  });

  it("且或模式列：规则条数为响应式计数", () => {
    const formValue = ref<RecordType>({ rules: [{}, {}] });
    const { columns } = build();
    const column: Record<string, unknown> = { prop: "mode_type" };
    columns.mode_type({ column, formValue });

    const render = column["renderField"] as (
      value: unknown,
      onChange: (value: unknown) => void
    ) => { props: { ruleCount: { value: number } } };
    const vnode = render(1, () => undefined);
    expect(vnode.props.ruleCount.value).toBe(2);

    formValue.value.rules.push({});
    expect(vnode.props.ruleCount.value).toBe(3);

    formValue.value.rules = undefined as never;
    expect(vnode.props.ruleCount.value).toBe(0);
  });

  it("规则编辑器列：隐藏标签并注入字段/菜单/匹配符上下文", () => {
    const valuesData = ref<FieldLookupItem[]>([]);
    const matchTexts = ref<Record<string, string>>({ eq: "等于" });
    const menuContextOptions = ref([{ value: "m1", label: "菜单1" }]);
    const { columns } = build({ valuesData, matchTexts, menuContextOptions });
    const column: Record<string, unknown> = { prop: "rules" };
    const formValue = ref<RecordType>({ rules: [] });
    columns.rules({ column, formValue });

    expect(column["hasLabel"]).toBe(false);
    const onChange = (): void => undefined;
    const render = column["renderField"] as (
      value: unknown,
      onChange: (value: unknown) => void,
      props?: { fieldProps?: unknown }
    ) => { props: Record<string, unknown> };
    const vnode = render(undefined, onChange, {
      fieldProps: { disabled: true }
    });
    expect(vnode.props.class).toBe("w-full");
    expect(vnode.props.dataList).toEqual([]);
    expect(vnode.props.valuesData).toBe(valuesData.value);
    expect(vnode.props.matchTexts).toBe(matchTexts.value);
    expect(vnode.props.menus).toBe(menuContextOptions.value);
    expect(vnode.props.formValue).toBe(formValue);
    expect(vnode.props.onChange).toBe(onChange);
    expect(vnode.props.disabled).toBe(true);

    const withRows = render([{ field: "a" }], onChange);
    expect(withRows.props.dataList).toEqual([{ field: "a" }]);
  });
});
