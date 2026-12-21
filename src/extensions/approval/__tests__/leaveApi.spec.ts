import { describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({ http: { request: requestMock } }));

import { leaveApi } from "@/extensions/approval/api/approval/leave";

/**
 * 请假 API 契约测试（自 src/api/system/apiModules3.spec.ts 拆出，随扩展归属）：
 * 逐方法断言「方法 + URL + 载荷」。
 */

describe("leaveApi 请假", () => {
  it("submit / cancel / stats", () => {
    leaveApi.submit("lv1");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/approval/leaves/lv1/submit",
      { params: {}, data: {} },
      {}
    );

    leaveApi.cancel("lv1");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/approval/leaves/lv1/cancel",
      { params: {}, data: {} },
      {}
    );

    leaveApi.stats();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/approval/leaves/stats",
      { params: {}, data: {} },
      {}
    );
  });
});
