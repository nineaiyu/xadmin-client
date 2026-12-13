import { ref } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ preview: vi.fn() }));

vi.mock("@/api/system/codegen", () => ({
  systemCodeGenApi: {
    preview: (...args: unknown[]) => apiMock.preview(...args)
  }
}));

import { useCodegenPreview } from "../useCodegenPreview";
import type { CodegenArtifact } from "@/api/system/codegen";

function setup(ready = true) {
  const artifacts = ref<CodegenArtifact[]>([]);
  const preview = useCodegenPreview({
    t: ((key: string) => key) as never,
    buildPayload: () => ({ model: "demo.Book" }) as never,
    isReady: () => ready,
    artifacts
  });
  return { artifacts, ...preview };
}

/** 挂起的预览请求：按下标手动 resolve */
function deferPreview() {
  const resolvers: Array<(value: unknown) => void> = [];
  apiMock.preview.mockImplementation(
    () => new Promise(resolve => resolvers.push(resolve))
  );
  return resolvers;
}

describe("代码生成实时预览的响应序号", () => {
  beforeEach(() => {
    apiMock.preview.mockReset();
  });

  it("第二次预览先返回、第一次后返回：产物只保留最新一次", async () => {
    const resolvers = deferPreview();
    const ctx = setup();

    const first: Promise<void> = ctx.runPreview();
    const second: Promise<void> = ctx.runPreview();
    expect(apiMock.preview).toHaveBeenCalledTimes(2);

    resolvers[1]({ code: 1000, data: [{ path: "second.py" }] });
    await second;
    expect(ctx.artifacts.value).toEqual([{ path: "second.py" }]);
    expect(ctx.previewLoading.value).toBe(false);

    // 慢响应后到：不得覆盖新模型 / 新一轮的产物
    resolvers[0]({ code: 1000, data: [{ path: "first.py" }] });
    await first;
    expect(ctx.artifacts.value).toEqual([{ path: "second.py" }]);
    expect(ctx.previewLoading.value).toBe(false);
  });

  it("切模型清场后，在途预览的响应与加载态都不落位", async () => {
    const resolvers = deferPreview();
    const ctx = setup();

    const pending = ctx.runPreview();
    expect(ctx.previewLoading.value).toBe(true);

    ctx.invalidatePreview();
    expect(ctx.previewLoading.value).toBe(false);

    resolvers[0]({ code: 1000, data: [{ path: "old.py" }] });
    await pending;
    expect(ctx.artifacts.value).toEqual([]);
    expect(ctx.previewLoading.value).toBe(false);
  });

  it("业务码失败写错误条；未选模型时不发请求", async () => {
    apiMock.preview.mockResolvedValue({ code: 1001, detail: "模型无效" });
    const ctx = setup();
    await ctx.runPreview();
    expect(ctx.previewError.value).toBe("模型无效");

    const notReady = setup(false);
    await notReady.runPreview();
    expect(apiMock.preview).toHaveBeenCalledTimes(1);
  });
});
