import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ models: vi.fn() }));

vi.mock("@/api/system/codegen", () => ({
  systemCodeGenApi: { models: state.models }
}));

import { useCodegenModels } from "../useCodegenModels";

const t = ((key: string) => key) as never;

describe("代码生成模型清单", () => {
  it("无 models 权限点时不发请求", async () => {
    const { loadModels, modelsError } = useCodegenModels({
      t,
      canLoadModels: false
    });
    await loadModels();
    expect(state.models).not.toHaveBeenCalled();
    expect(modelsError.value).toBe("");
  });

  it("请求异常归一为可读错误并收口加载态", async () => {
    state.models.mockRejectedValue({ detail: "无权限访问" });
    const { loadModels, models, modelsError, modelsLoading } = useCodegenModels(
      {
        t,
        canLoadModels: true
      }
    );
    await loadModels();
    expect(models.value).toEqual([]);
    expect(modelsError.value).toBe("无权限访问");
    expect(modelsLoading.value).toBe(false);
  });

  it("业务码失败按详情提示，成功写入清单", async () => {
    state.models.mockResolvedValue({ code: 1001, detail: "服务异常" });
    const failed = useCodegenModels({ t, canLoadModels: true });
    await failed.loadModels();
    expect(failed.modelsError.value).toBe("服务异常");

    state.models.mockResolvedValue({
      code: 1000,
      data: [{ label: "demo.Book", verbose_name: "图书" }]
    });
    const { loadModels, models, modelsError } = useCodegenModels({
      t,
      canLoadModels: true
    });
    await loadModels();
    expect(models.value).toHaveLength(1);
    expect(modelsError.value).toBe("");
  });
});
