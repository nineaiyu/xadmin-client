import { describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({ http: { request: requestMock } }));

import { maskApi } from "@/extensions/datamask/api/system/mask";

/**
 * 脱敏规则 API 契约测试（自 src/api/system/apiModules.spec.ts 拆出，随扩展归属）：
 * 逐方法断言「方法 + URL + 载荷」。
 */

describe("maskApi 脱敏规则", () => {
  it("preview 透传规则角色与预览视角角色", () => {
    maskApi.preview({
      values: ["13800000000"],
      rule: { mask_type: "phone", roles: ["r1"] },
      viewer_roles: ["r2"]
    });
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/audit/mask-rules/preview",
      {
        params: {},
        data: {
          values: ["13800000000"],
          rule: { mask_type: "phone", roles: ["r1"] },
          viewer_roles: ["r2"]
        }
      },
      {}
    );
  });
});
