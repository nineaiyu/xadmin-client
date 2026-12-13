import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useRiskQuickFilter } from "../useRiskQuickFilter";

/** 统计 chip 快捷筛选 → 列表取数 */
function setup() {
  const handleGetData = vi.fn();
  const tableRef = ref({ handleGetData });
  return { handleGetData, ...useRiskQuickFilter(tableRef) };
}

describe("账号风险统计 chip 快捷筛选", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("点击 chip 回到第一页并按分组写入筛选条件", () => {
    const ctx = setup();

    ctx.onStatsChip({ group: "level", chip: { key: "high" } });

    expect(ctx.quickFilter.value).toEqual({ level: "high" });
    expect(ctx.handleGetData).toHaveBeenCalledWith({ page: 1 });
  });

  it("再次点击同一 chip 取消筛选，同样回到第一页", () => {
    const ctx = setup();
    const payload = { group: "status", chip: { key: "pending" } };

    ctx.onStatsChip(payload);
    ctx.onStatsChip(payload);

    expect(ctx.quickFilter.value).toEqual({});
    expect(ctx.handleGetData).toHaveBeenCalledTimes(2);
    expect(ctx.handleGetData).toHaveBeenLastCalledWith({ page: 1 });
  });

  it("清除快捷筛选回到第一页；无筛选时不触发取数", () => {
    const ctx = setup();

    ctx.clearQuickFilter();
    expect(ctx.handleGetData).not.toHaveBeenCalled();

    ctx.onStatsChip({ group: "type", chip: { key: "weak_password" } });
    ctx.clearQuickFilter();

    expect(ctx.quickFilter.value).toEqual({});
    expect(ctx.handleGetData).toHaveBeenCalledTimes(2);
    expect(ctx.handleGetData).toHaveBeenLastCalledWith({ page: 1 });
  });
});
