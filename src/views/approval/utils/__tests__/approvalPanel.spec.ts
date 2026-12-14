import { describe, expect, it } from "vitest";

import {
  approverText,
  batchFailedDetail,
  canActRow,
  currentAssigneeNames,
  isChainRow
} from "../approvalHelpers";

const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

describe("isChainRow / canActRow", () => {
  it("treats rows with current_level > 0 as chain rows", () => {
    expect(isChainRow({ current_level: 1 })).toBe(true);
    expect(isChainRow({ current_level: 0 })).toBe(false);
    expect(isChainRow({})).toBe(false);
    expect(isChainRow(undefined)).toBe(false);
  });

  it("restricts chain rows to current assignees (can_act)", () => {
    expect(canActRow({ current_level: 2, can_act: true })).toBe(true);
    expect(canActRow({ current_level: 2, can_act: false })).toBe(false);
    expect(canActRow({ current_level: 2 })).toBe(false);
  });

  it("keeps flat rows always actionable", () => {
    expect(canActRow({})).toBe(true);
    expect(canActRow(undefined)).toBe(true);
  });
});

describe("approverText", () => {
  it("renders current assignees for chain rows with level prefix", () => {
    const text = approverText(
      {
        current_level: 3,
        current_assignees: [{ username: "alice" }, { username: "bob" }]
      },
      t,
      "zh"
    );
    expect(text).toBe(
      `approval.levelNo:${JSON.stringify({ n: 3 })} · alice、bob`
    );
  });

  it("falls back to pending label when chain row has no assignees", () => {
    const text = approverText({ current_level: 1, current_assignees: [] }, t);
    expect(text).toBe(
      `approval.levelNo:${JSON.stringify({ n: 1 })} · approval.pendingApprover`
    );
  });

  it("joins assignees with the locale separator (English uses ASCII comma)", () => {
    const text = approverText(
      {
        current_level: 1,
        current_assignees: [{ username: "alice" }, { username: "bob" }]
      },
      t,
      "en"
    );
    expect(text).toBe(`approval.levelNo:{"n":1} · alice, bob`);
  });

  it("renders flat rows with the actual approver username", () => {
    expect(approverText({ approver: { username: "carol" } }, t)).toBe("carol");
    expect(approverText({}, t)).toBe("approval.pendingApprover");
  });
});

describe("currentAssigneeNames", () => {
  it("maps username with pk fallback and drops empty entries", () => {
    expect(
      currentAssigneeNames({
        current_assignees: [
          { username: "alice" },
          { pk: 2 },
          { username: "" },
          {}
        ]
      })
    ).toEqual(["alice", 2]);
  });

  it("returns empty list for flat rows", () => {
    expect(currentAssigneeNames({})).toEqual([]);
    expect(currentAssigneeNames(undefined)).toEqual([]);
  });
});

describe("batchFailedDetail", () => {
  it("joins failures as pk-prefix: detail with Chinese semicolon", () => {
    expect(
      batchFailedDetail([
        { pk: "11111111-aaaa-bbbb-cccc-000000000001", detail: "已通过" },
        { pk: "22222222-aaaa-bbbb-cccc-000000000002", detail: "状态变更" }
      ])
    ).toBe("11111111: 已通过；22222222: 状态变更");
  });

  it("returns empty string for no failures", () => {
    expect(batchFailedDetail([])).toBe("");
  });
});
