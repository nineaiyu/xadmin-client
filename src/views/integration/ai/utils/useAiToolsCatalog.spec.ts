import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import type { AiConsoleFeature, AiToolItem, AiToolsResult } from "@/api/ai/ai";

const mocks = vi.hoisted(() => ({
  addDrawer: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/components/ReDrawer", () => ({ addDrawer: mocks.addDrawer }));
vi.mock("@/components/ReDialog/size", () => ({
  drawerSize: (size: string) => `size-${size}`
}));

import { useAiToolsCatalog } from "./useAiToolsCatalog";

const tool: AiToolItem = {
  name: "query_dataset",
  description: "查询数据集",
  inputSchema: { type: "object", properties: {}, required: [] }
};

const build = (feature: AiConsoleFeature, tools: AiToolsResult | null) =>
  useAiToolsCatalog({
    feature: ref<AiConsoleFeature>(feature),
    tools: ref<AiToolsResult | null>(tools)
  });

describe("useAiToolsCatalog 工具目录", () => {
  it("入口只在指令执行且确有工具时出现", () => {
    const withTools: AiToolsResult = { action_enabled: true, tools: [tool] };
    expect(build("action", withTools).showToolCatalog.value).toBe(true);
    expect(build("docs", withTools).showToolCatalog.value).toBe(false);
    expect(
      build("action", { action_enabled: true, tools: [] }).showToolCatalog.value
    ).toBe(false);
    expect(build("action", null).showToolCatalog.value).toBe(false);
  });

  it("工具清单加载失败（无清单）时不暴露入口", () => {
    expect(build("action", null).showToolCatalog.value).toBe(false);
  });

  it("打开目录：抽屉只接收工具清单，不渲染页脚", () => {
    const tools: AiToolsResult = { action_enabled: true, tools: [tool] };
    build("action", tools).openToolCatalog();

    expect(mocks.addDrawer).toHaveBeenCalledTimes(1);
    const options = mocks.addDrawer.mock.calls[0][0];
    expect(options.title).toBe("ai.toolCatalogTitle");
    expect(options.size).toBe("size-sm");
    expect(options.hideFooter).toBe(true);
    expect(options.contentRenderer().props.tools).toEqual([tool]);
  });

  it("清单未拉到时抽屉内容为空数组而不是 undefined", () => {
    build("action", null).openToolCatalog();
    const options = mocks.addDrawer.mock.calls[0][0];
    expect(options.contentRenderer().props.tools).toEqual([]);
  });
});
