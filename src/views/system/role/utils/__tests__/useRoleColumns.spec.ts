import { describe, expect, it, vi } from "vitest";
import { isVNode, type VNode } from "vue";
import type { PageTableColumn } from "@/components/RePlusPage";

const mocks = vi.hoisted(() => ({
  router: { push: vi.fn() },
  hasAuth: vi.fn((_code: string) => true)
}));

vi.mock("vue-router", () => ({ useRouter: () => mocks.router }));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/router/utils", () => ({ hasAuth: mocks.hasAuth }));
vi.mock("@/components/RePlusPage", () => ({
  formatPageColumns: (
    columns: Array<Record<string, unknown>>,
    handlers: Record<string, (column: Record<string, unknown>) => void>
  ) => {
    columns.forEach(column => {
      const key = (column._column as { key?: string } | undefined)?.key;
      if (typeof key === "string") handlers[key]?.(column);
    });
    return columns;
  }
}));

import { useRoleColumns } from "../useRoleColumns";

type AnyColumn = PageTableColumn & Record<string, unknown>;

const column = (key: string, extra: Record<string, unknown> = {}): AnyColumn =>
  ({ _column: { key }, prop: key, ...extra }) as AnyColumn;

/** 汇总 VNode / 纯文本的可读文本（含数组 children 与 slot 函数 children） */
function textOf(vnode: VNode | string): string {
  if (typeof vnode === "string") return vnode;
  return renderableText(vnode.children);
}

function renderableText(children: unknown): string {
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }
  if (typeof children === "function") {
    return renderableText((children as () => unknown)());
  }
  if (Array.isArray(children)) {
    return children.map(renderableText).join("");
  }
  // 组件 vnode 的函数式 children 会被归一化为 slots 对象（{ default: fn }）
  if (children && typeof children === "object" && "default" in children) {
    return renderableText((children as { default: unknown }).default);
  }
  return "";
}

const renderCell = (columnValue: AnyColumn, row: Record<string, unknown>) =>
  (
    columnValue.cellRenderer as (scope: {
      row: Record<string, unknown>;
    }) => VNode | string
  )({ row });

describe("useRoleColumns 列宽与渲染", () => {
  it("列表列宽收敛：识别列保宽度，描述收窄，时间列一行完整", () => {
    const { listColumnsFormat } = useRoleColumns();
    const columns = [
      column("pk"),
      column("name"),
      column("code"),
      column("is_active"),
      column("builtin"),
      column("user_count"),
      column("description"),
      column("updated_time", { width: 180 })
    ];
    const result = listColumnsFormat(columns);

    expect(result).toBe(columns);
    const byKey = Object.fromEntries(columns.map(c => [c._column?.key, c]));
    expect(byKey.pk.minWidth).toBe(70);
    expect(byKey.name.minWidth).toBe(130);
    expect(byKey.code.minWidth).toBe(126);
    expect(byKey.is_active.width).toBe(90);
    expect(byKey.description.minWidth).toBe(86);
    expect(byKey.updated_time.width).toBe(168);
    expect(byKey.user_count.minWidth).toBe(90);
    // 内置列：只读标签的固定窄列（标签内容 2 字）
    expect(byKey.builtin.width).toBe(72);
  });

  it("内置列渲染只读标签，非内置行占位", () => {
    const { listColumnsFormat } = useRoleColumns();
    const builtin = column("builtin");
    listColumnsFormat([builtin]);

    const tag = renderCell(builtin, { builtin: true });
    expect(isVNode(tag)).toBe(true);
    expect(textOf(tag)).toBe("systemRole.builtin");
    expect(renderCell(builtin, { builtin: false })).toBe("-");
  });

  it("用户数列：有跳转权限时渲染链接并携带角色筛选", () => {
    mocks.hasAuth.mockReturnValue(true);
    const { listColumnsFormat } = useRoleColumns();
    const userCount = column("user_count");
    listColumnsFormat([userCount]);

    const link = renderCell(userCount, { user_count: 3, pk: "r-1" });
    expect(textOf(link)).toBe("3");
    ((link as VNode).props?.onClick as () => void)();
    expect(mocks.router.push).toHaveBeenCalledWith({
      path: "/system/user/index",
      query: { role: "r-1" }
    });
  });

  it("用户数列：无用户页权限时退化为纯文本", () => {
    mocks.hasAuth.mockReturnValue(false);
    const { listColumnsFormat } = useRoleColumns();
    const userCount = column("user_count");
    listColumnsFormat([userCount]);

    const text = renderCell(userCount, { user_count: 5 });
    expect(text).toBe("5");
    mocks.hasAuth.mockReturnValue(true);
  });

  it("未登记的列原样保留", () => {
    const { listColumnsFormat } = useRoleColumns();
    const untouched = column("other", { minWidth: 66 });
    listColumnsFormat([untouched]);
    expect(untouched).toEqual({
      _column: { key: "other" },
      prop: "other",
      minWidth: 66
    });
  });
});
