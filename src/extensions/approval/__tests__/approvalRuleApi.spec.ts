import { beforeEach, describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({ http: { request: requestMock } }));

import { approvalRuleApi } from "@/extensions/approval/api/approval/approvalRule";

/**
 * 审批规则 API 契约测试（自 src/api/system/apiModules3.spec.ts 拆出，随扩展归属）：
 * 逐方法断言「方法 + URL + 载荷」。
 */

describe("approvalRuleApi 审批规则", () => {
  beforeEach(() => requestMock.mockReset());

  it("candidateOptions", () => {
    approvalRuleApi.candidateOptions();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/approval/approval-rules/candidate-options",
      { params: {}, data: {} },
      {}
    );
  });
});
