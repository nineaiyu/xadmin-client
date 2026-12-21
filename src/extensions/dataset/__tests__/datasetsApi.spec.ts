import { describe, expect, it, vi } from "vitest";

const { requestMock } = vi.hoisted(() => ({ requestMock: vi.fn() }));

vi.mock("@/utils/http", () => ({
  http: {
    request: requestMock,
    upload: vi.fn(),
    autoDownload: vi.fn(),
    download: vi.fn()
  }
}));

import { datasetApi } from "@/extensions/dataset/api/dataset/datasets";

/**
 * 数据集 API 契约测试（自 src/api/system/apiModules4.spec.ts 拆出，随数据集扩展
 * 归属）：逐方法断言「方法 + URL + 载荷」。
 */

describe("datasets 数据集动作", () => {
  it("meta / execute / aggregate", () => {
    datasetApi.meta();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/dataset/datasets/meta",
      { params: {}, data: {} },
      {}
    );

    datasetApi.execute("ds1", { params: { limit: 10 } });
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/dataset/datasets/ds1/execute",
      { params: {}, data: { params: { limit: 10 } } },
      {}
    );

    // 报表明细预览等调用方带 max_rows：随载荷原样下发（服务端与 row_limit
    // 取小者下推 SQL，避免为前端切片全量物化）
    datasetApi.execute("ds1", { max_rows: 100 });
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/dataset/datasets/ds1/execute",
      { params: {}, data: { max_rows: 100 } },
      {}
    );

    datasetApi.aggregate("ds1", { type: "sum" });
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/dataset/datasets/ds1/aggregate",
      { params: {}, data: { type: "sum" } },
      {}
    );
  });
});
