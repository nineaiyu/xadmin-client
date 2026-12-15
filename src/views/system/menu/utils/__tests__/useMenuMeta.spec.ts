import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  fetchAllRows: vi.fn()
}));

vi.mock("@/utils/fetchAllRows", () => ({ fetchAllRows: state.fetchAllRows }));
vi.mock("@/api/system/field", () => ({
  modelLabelFieldApi: { list: vi.fn() }
}));
vi.mock("@/views/system/hooks", () => ({ formatFiledAppParent: vi.fn() }));

import { useMenuMeta } from "../useMenuMeta";

describe("菜单页元数据降级", () => {
  afterEach(() => {
    state.fetchAllRows.mockReset();
    vi.restoreAllMocks();
  });

  it("关联模型候选请求失败时降级留痕，不产生未捕获的 Promise 拒绝", async () => {
    const warn = vi.spyOn(console, "warn").mockReturnValue(undefined);
    state.fetchAllRows.mockRejectedValue(new Error("network down"));

    const meta = useMenuMeta({ api: {} as never });
    meta.loadModels();
    // 等两轮微任务：拒绝落定 + catch 分支执行
    await Promise.resolve();
    await Promise.resolve();

    expect(warn).toHaveBeenCalledWith(
      "[menu] 关联模型候选加载失败，已降级",
      "network down"
    );
    expect(meta.modelList.value).toEqual([]);
  });
});
