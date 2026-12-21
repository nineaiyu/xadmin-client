import { describe, expect, it, vi } from "vitest";
import type { VNode } from "vue";
import type { PageTableColumn } from "@/components/RePlusPage";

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

import { useDesignerColumns } from "../designerColumns";

type AnyColumn = PageTableColumn & Record<string, unknown>;

const column = (key: string, extra: Record<string, unknown> = {}): AnyColumn =>
  ({ _column: { key }, prop: key, ...extra }) as AnyColumn;

const t = (key: string) => key;

/** 汇总 VNode 的可读文本（含数组 children） */
function textOf(vnode: VNode): string {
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
    }) => VNode
  )({
    row
  });

describe("useDesignerColumns 列宽与渲染", () => {
  it("列宽档位写入对应列，时间列覆盖 datetime 默认 180", () => {
    const { listColumnsFormat } = useDesignerColumns({ t });
    const columns = [
      column("name"),
      column("schema"),
      column("approval_flow"),
      column("is_active"),
      column("approval_required"),
      column("description"),
      column("updated_time", { width: 180 })
    ];
    const result = listColumnsFormat(columns);

    expect(result).toBe(columns);
    const byKey = Object.fromEntries(columns.map(c => [c._column?.key, c]));
    expect(byKey.name.minWidth).toBe(140);
    expect(byKey.schema.minWidth).toBe(100);
    expect(byKey.approval_flow.minWidth).toBe(110);
    expect(byKey.is_active.width).toBe(90);
    expect(byKey.approval_required.width).toBe(100);
    expect(byKey.description.minWidth).toBe(84);
    expect(byKey.updated_time.width).toBe(170);
  });

  it("schema 列渲染字段数，布尔列渲染语义 tag", () => {
    const { listColumnsFormat } = useDesignerColumns({ t });
    const schema = column("schema");
    const isActive = column("is_active");
    listColumnsFormat([schema, isActive]);

    expect(textOf(renderCell(schema, { schema_fields_count: 5 }))).toBe("5");
    expect(textOf(renderCell(schema, {}))).toBe("0");
    expect(textOf(renderCell(isActive, { is_active: true }))).toBe(
      "dform.active"
    );
  });

  it("详情列格式化过滤 schema 列", () => {
    const { detailColumnsFormat } = useDesignerColumns({ t });
    const schema = column("schema");
    const name = column("name");
    expect(detailColumnsFormat([schema, name])).toEqual([name]);
  });
});
