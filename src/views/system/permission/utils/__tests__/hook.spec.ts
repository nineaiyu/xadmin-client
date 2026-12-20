import { describe, expect, it, vi } from "vitest";
import type { PageColumn, PageTableColumn } from "@/components/RePlusPage";

vi.mock("vue-i18n", async importOriginal => {
  const actual = await importOriginal<typeof import("vue-i18n")>();
  return {
    ...actual,
    useI18n: () => ({
      t: (key: string, params?: object) =>
        params ? `${key}:${JSON.stringify(params)}` : key
    })
  };
});

vi.mock("@/router/utils", () => ({
  hasAuth: () => true,
  usePageAuth: () => ({ list: true, create: true, update: true })
}));

vi.mock("@/components/RePlusPage", async () => {
  const { defineListPage } =
    await import("@/components/RePlusPage/src/utils/defineListPage");
  const { formatPageColumns } =
    await import("@/components/RePlusPage/src/utils/formatColumns");
  return { defineListPage, formatPageColumns };
});

// 注册表数据源有网络请求与 onMounted，改为空数据面（列装配不消费具体内容）
vi.mock("../usePermissionLookups", async () => {
  const { ref, computed } = await import("vue");
  return {
    usePermissionLookups: () => ({
      fieldLookupsData: ref([]),
      fieldLookupsRole: ref([]),
      valuesData: ref([]),
      matchTexts: ref({}),
      menuRows: ref([]),
      menuDenied: ref(false),
      fieldDenied: ref(false),
      missingPermissions: computed(() => []),
      lookupBlocked: computed(() => false),
      menuContextOptions: computed(() => [])
    })
  };
});

import { useDataPermission } from "../hook";

type VNodeLike = {
  props?: Record<string, unknown>;
  children?: unknown;
};

/** 提取 ElTag 渲染的文案（children 为函数或字符串数组） */
function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  const vnode = node as VNodeLike;
  if (typeof vnode.children === "function") {
    return textOf((vnode.children as () => unknown)());
  }
  const slots = vnode.children as { default?: () => unknown } | undefined;
  if (slots && typeof slots.default === "function") {
    return textOf(slots.default());
  }
  return textOf(vnode.children);
}

const keys = [
  "name",
  "mode_type",
  "rule_count",
  "menu_count",
  "user_count",
  "dept_count",
  "roles",
  "created_time"
];

function setup() {
  const page = useDataPermission();
  const columns: PageTableColumn[] = keys.map(key => ({
    _column: { key }
  }));
  const result = page.listColumnsFormat!(columns);
  const byKey = new Map(
    columns.map(column => [column._column?.key, column] as const)
  );
  const cell = (key: string, row: Record<string, unknown>) => {
    const renderer = byKey.get(key)?.cellRenderer as
      ((data: { row: Record<string, unknown> }) => unknown) | undefined;
    return renderer!({ row });
  };
  return { page, columns, result, byKey, cell };
}

describe("useDataPermission 返回面", () => {
  it("在列表页基础上追加 lookupAlert，并暴露试算操作按钮", () => {
    const { page } = setup();
    expect(Object.keys(page)).toEqual([
      "api",
      "auth",
      "tableRef",
      "t",
      "addOrEditOptions",
      "listColumnsFormat",
      "operationButtonsProps",
      "detailColumnsFormat",
      "lookupAlert"
    ]);
    expect(page.lookupAlert?.value).toBe("");
    // 操作列 props 可能以 ref 或纯对象下发（框架两态），取纯对象后再断言
    const operationProps = page.operationButtonsProps;
    const props =
      operationProps && "value" in operationProps
        ? operationProps.value
        : operationProps;
    const buttons = props?.buttons ?? [];
    expect(props?.width).toBe(180);
    expect(buttons.map(button => button.code)).toEqual(["trial", "detail"]);
  });
});

describe("useDataPermission 列装配", () => {
  it("返回入参数组并设置固定宽度/最小宽度", () => {
    const { columns, result, byKey } = setup();
    expect(result).toBe(columns);
    expect(byKey.get("name")?.minWidth).toBe(180);
    expect(byKey.get("mode_type")?.width).toBe(110);
    expect(byKey.get("rule_count")?.width).toBe(90);
    expect(byKey.get("menu_count")?.minWidth).toBe(150);
    expect(byKey.get("user_count")?.width).toBe(100);
    expect(byKey.get("dept_count")?.width).toBe(100);
    expect(byKey.get("roles")?.minWidth).toBe(160);
    expect(byKey.get("created_time")?.width).toBe(170);
  });

  it("绑定角色列：角色名标签平铺，无绑定显示占位", () => {
    const { cell } = setup();
    expect(textOf(cell("roles", { roles: [] }))).toBe("-");
    expect(textOf(cell("roles", {}))).toBe("-");
    expect(
      textOf(
        cell("roles", { roles: [{ pk: "r1", name: "管理员", code: "admin" }] })
      )
    ).toBe("管理员");
    expect(
      textOf(
        cell("roles", {
          roles: [
            { pk: "r1", name: "管理员" },
            { pk: "r2", name: "运营" }
          ]
        })
      )
    ).toBe("管理员运营");
  });

  it("详情列同步绑定角色渲染（避免对象数组 JSON 兜底）", () => {
    const { page } = setup();
    const column = { _column: { key: "roles" } } as PageColumn;
    const result = page.detailColumnsFormat!([column]);
    expect(result[0]).toBe(column);
    const render = column["render"] as (value: unknown) => unknown;
    expect(textOf(render([{ pk: "r1", name: "管理员", code: "admin" }]))).toBe(
      "管理员"
    );
    expect(textOf(render([]))).toBe("-");
  });

  it("且或模式标签：单条规则固定标注，多条按模式取色与文案", () => {
    const { cell } = setup();

    expect(textOf(cell("mode_type", { mode_type: 1, rule_count: 0 }))).toBe(
      "systemPermission.list.modeSingle"
    );
    expect(textOf(cell("mode_type", { mode_type: 1, rule_count: 1 }))).toBe(
      "systemPermission.list.modeSingle"
    );

    const andTag = cell("mode_type", {
      mode_type: 1,
      rule_count: 2
    }) as VNodeLike;
    expect(textOf(andTag)).toBe("systemPermission.modeAndShort");
    expect(andTag.props?.type).toBe("warning");

    const orTag = cell("mode_type", {
      mode_type: { value: 0 },
      rule_count: "3"
    }) as VNodeLike;
    expect(textOf(orTag)).toBe("systemPermission.modeOrShort");
    expect(orTag.props?.type).toBe("primary");
  });

  it("生效范围标签：未绑定菜单为通用，绑定后显示接口数", () => {
    const { cell } = setup();

    expect(textOf(cell("menu_count", { menu_count: 0 }))).toBe(
      "systemPermission.list.scopeAll"
    );
    expect(textOf(cell("menu_count", {}))).toBe(
      "systemPermission.list.scopeAll"
    );

    const scoped = cell("menu_count", { menu_count: 2 }) as VNodeLike;
    expect(textOf(scoped)).toBe('systemPermission.list.scopeApis:{"count":2}');
    expect(scoped.props?.type).toBe("info");
  });

  it("统计列按列 key 取行值，缺失回落 0", () => {
    const { cell } = setup();
    expect(cell("rule_count", { rule_count: 5 })).toBe("5");
    expect(cell("rule_count", {})).toBe("0");
    expect(cell("user_count", { user_count: 4, dept_count: 9 })).toBe("4");
    expect(cell("dept_count", { user_count: 4, dept_count: 9 })).toBe("9");
    expect(cell("dept_count", {})).toBe("0");
  });
});
