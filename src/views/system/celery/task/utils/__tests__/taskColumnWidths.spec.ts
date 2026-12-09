import { describe, expect, it, vi } from "vitest";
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

import { applyTaskColumnWidths } from "../taskColumnWidths";

type AnyColumn = PageTableColumn & Record<string, unknown>;

const column = (key: string, extra: Record<string, unknown> = {}): AnyColumn =>
  ({ _column: { key }, prop: key, ...extra }) as AnyColumn;

describe("applyTaskColumnWidths 定时任务列宽带", () => {
  it("识别列拿到更宽的档位，时间列收窄为一行完整宽度", () => {
    const columns = [
      column("pk"),
      column("name"),
      column("enabled"),
      column("task"),
      column("crontab"),
      column("interval"),
      column("one_off"),
      column("last_run_at", { width: 180 }),
      column("total_run_count"),
      column("date_changed", { width: 180 }),
      column("description")
    ];
    const result = applyTaskColumnWidths(columns);

    expect(result).toBe(columns);
    const byKey = Object.fromEntries(columns.map(c => [c._column?.key, c]));
    expect(byKey.name.minWidth).toBe(220);
    expect(byKey.task.minWidth).toBe(180);
    expect(byKey.crontab.minWidth).toBe(170);
    expect(byKey.pk.minWidth).toBe(60);
    expect(byKey.enabled.width).toBe(100);
    expect(byKey.interval.minWidth).toBe(110);
    expect(byKey.one_off.width).toBe(90);
    expect(byKey.total_run_count.minWidth).toBe(90);
    expect(byKey.description.minWidth).toBe(140);
    // 时间列覆盖 datetime 渲染器的 width=180，保持 19 字符时间串一行
    expect(byKey.last_run_at.width).toBe(165);
    expect(byKey.date_changed.width).toBe(165);
  });

  it("未登记的列原样保留", () => {
    const untouched = column("other", { minWidth: 66 });
    applyTaskColumnWidths([untouched]);
    expect(untouched).toEqual({
      _column: { key: "other" },
      prop: "other",
      minWidth: 66
    });
  });
});
