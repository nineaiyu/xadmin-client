import { describe, expect, it } from "vitest";
import { formatSyncSummary } from "./syncSummary";

describe("formatSyncSummary", () => {
  it("按后端固定顺序输出非零计数", () => {
    expect(
      formatSyncSummary({
        conflict_users: 1,
        created_users: 3,
        total_entries: 120,
        updated_users: 0
      })
    ).toBe("total_entries 120 · created_users 3 · conflict_users 1");
  });

  it("全零 / 空 / 非法载荷返回空串", () => {
    expect(formatSyncSummary({ created_users: 0 })).toBe("");
    expect(formatSyncSummary({})).toBe("");
    expect(formatSyncSummary(null)).toBe("");
    expect(formatSyncSummary("oops")).toBe("");
  });

  it("非数值字段（跳过原因等）不进入摘要文本", () => {
    expect(
      formatSyncSummary({ skipped: true, reason: "off", created_users: 2 })
    ).toBe("created_users 2");
  });

  it("未知键按字母序补在已知键之后", () => {
    expect(formatSyncSummary({ zeta: 1, alpha: 2, created_users: 1 })).toBe(
      "created_users 1 · alpha 2 · zeta 1"
    );
  });
});
