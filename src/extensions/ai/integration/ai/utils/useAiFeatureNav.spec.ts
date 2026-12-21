import { describe, expect, it, vi } from "vitest";
import { computed, nextTick, ref } from "vue";
import type { AiConsoleFeature } from "@/api/ai/ai";

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));

import { useAiFeatureNav } from "./useAiFeatureNav";

/** 左栏入口按权限点组装，并维护当前入口 */
const build = (init: {
  feature?: AiConsoleFeature;
  ask?: boolean;
  interpret?: boolean;
  execute?: boolean;
}) => {
  const ask = ref(init.ask ?? false);
  const interpret = ref(init.interpret ?? false);
  const execute = ref(init.execute ?? false);
  const feature = ref<AiConsoleFeature>(init.feature ?? "docs");
  const nav = useAiFeatureNav({
    feature,
    canAsk: computed(() => ask.value),
    canInterpret: computed(() => interpret.value),
    canExecute: computed(() => execute.value)
  });
  return { nav, feature, ask, interpret, execute };
};

describe("useAiFeatureNav 入口装配", () => {
  it("只授问答权限时只出现文档问答入口", () => {
    const { nav } = build({ ask: true });
    expect(nav.entries.value.map(item => item.key)).toEqual(["docs"]);
    expect(nav.activeEntry.value?.key).toBe("docs");
  });

  it("三项权限齐全时按 问答 / 数据查询 / 指令执行 顺序排列", () => {
    const { nav } = build({ ask: true, interpret: true, execute: true });
    expect(nav.entries.value.map(item => item.key)).toEqual([
      "docs",
      "nl",
      "action"
    ]);
  });

  it("无任何入口权限时清单为空且无当前入口", () => {
    const { nav } = build({});
    expect(nav.entries.value).toEqual([]);
    expect(nav.activeEntry.value).toBeNull();
  });

  it("当前入口权限被收回后回落到第一个可用入口", async () => {
    const { nav, feature, execute } = build({
      feature: "action",
      ask: true,
      execute: true
    });
    expect(nav.activeEntry.value?.key).toBe("action");

    execute.value = false;
    await nextTick();
    expect(feature.value).toBe("docs");
    expect(nav.activeEntry.value?.key).toBe("docs");
  });
});
