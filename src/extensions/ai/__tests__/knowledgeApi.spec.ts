import { describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({ http: { request: requestMock } }));

import { knowledgeApi } from "@/extensions/ai/api/ai/knowledge";

/**
 * 知识库 API 契约测试（自 src/api/system/apiModules3.spec.ts 拆出，随扩展归属）：
 * 逐方法断言「方法 + URL + 载荷」。
 */

describe("knowledgeApi 知识库", () => {
  it("upload 落在资源根端点", () => {
    knowledgeApi.upload("手册", { content: "# 内容" });
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/ai/knowledge-documents",
      { params: {}, data: { name: "手册", content: "# 内容" } },
      {}
    );
  });

  it("syncRepo / batchToggle", () => {
    knowledgeApi.syncRepo();
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/ai/knowledge-documents/sync-repo",
      { params: {}, data: {} },
      {}
    );

    knowledgeApi.batchToggle([1, 2], false);
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/ai/knowledge-documents/batch-toggle",
      { params: {}, data: { pks: [1, 2], is_active: false } },
      {}
    );
  });
});
