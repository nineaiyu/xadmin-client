import { describe, expect, it, vi } from "vitest";
import { computed, ref } from "vue";
import type { AiConsoleFeature, AiStatus, AiToolsResult } from "@/api/ai/ai";
import type { AiFeatureEntry } from "../types";

vi.mock("vue-i18n", () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}(${Object.values(params).join(",")})` : key
  })
}));

import { useAiConsoleTexts } from "./useAiConsoleTexts";

const entry = (key: AiConsoleFeature): AiFeatureEntry => ({
  key,
  title: `title-${key}`,
  description: `desc-${key}`,
  icon: { render: () => null } as never
});

/** 右栏文案随当前入口切换 */
const build = (init: {
  feature: AiConsoleFeature;
  ready?: boolean;
  status?: AiStatus | null;
  tools?: AiToolsResult | null;
}) => {
  const feature = ref<AiConsoleFeature>(init.feature);
  const ready = ref(init.ready ?? true);
  const status = ref<AiStatus | null>(init.status ?? null);
  const tools = ref<AiToolsResult | null>(init.tools ?? null);
  const activeEntry = computed(() => entry(feature.value));
  const texts = useAiConsoleTexts({
    feature,
    ready: computed(() => ready.value),
    status,
    tools,
    activeEntry
  });
  return { texts, feature, ready };
};

describe("useAiConsoleTexts 文案派生", () => {
  it("占位与示例问题按入口切换", () => {
    const { texts, feature } = build({ feature: "docs" });
    expect(texts.placeholder.value).toBe("ai.askPlaceholder");
    expect(texts.examples.value).toEqual([
      "ai.exampleDocs1",
      "ai.exampleDocs2",
      "ai.exampleDocs3"
    ]);

    feature.value = "nl";
    expect(texts.placeholder.value).toBe("ai.nlPlaceholder");
    expect(texts.examples.value[0]).toBe("ai.exampleNl1");

    feature.value = "action";
    expect(texts.placeholder.value).toBe("ai.actionPlaceholder");
    expect(texts.examples.value[0]).toBe("ai.exampleAction1");
  });

  it("数据查询空态给出数据集前置条件", () => {
    const { texts } = build({ feature: "nl" });
    expect(texts.emptyText.value).toContain("ai.emptyMessages");
    expect(texts.emptyText.value).toContain("ai.nlDatasetHint");
  });

  it("副标题：文档问答给知识块数，指令执行给工具数，其余回落入口描述", () => {
    const status = { chunks: 12 } as AiStatus;
    const tools = { action_enabled: true, tools: [{}, {}] } as never;

    expect(build({ feature: "docs", status }).texts.subtitle.value).toBe(
      "ai.knowledgeChunks: 12"
    );
    expect(build({ feature: "action", tools }).texts.subtitle.value).toBe(
      "ai.actionToolCount(2)"
    );
    expect(build({ feature: "nl" }).texts.subtitle.value).toBe("desc-nl");
  });

  it("左栏页脚只在控制台可用时提示消息持久化", () => {
    expect(build({ feature: "docs" }).texts.navFooter.value).toBe(
      "ai.persistHint"
    );
    expect(build({ feature: "docs", ready: false }).texts.navFooter.value).toBe(
      ""
    );
  });
});
