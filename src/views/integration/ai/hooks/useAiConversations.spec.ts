import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

import type { AiConsoleFeature } from "@/api/ai/ai";

const mocks = vi.hoisted(() => ({
  conversations: vi.fn(),
  saveConversation: vi.fn(),
  deleteConversation: vi.fn()
}));

vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: {
    conversations: mocks.conversations,
    saveConversation: mocks.saveConversation,
    deleteConversation: mocks.deleteConversation
  }
}));
vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { useAiConversations } from "./useAiConversations";

const listOf = (ids: string[]) => ({
  code: 1000,
  data: { results: ids.map(id => ({ id, title: `t-${id}` })) }
});

const build = (feature: AiConsoleFeature = "docs") =>
  useAiConversations({
    t: ((key: string) => key) as never,
    feature: ref(feature)
  });

describe("useAiConversations 会话域", () => {
  beforeEach(() => {
    mocks.conversations.mockReset();
    mocks.saveConversation.mockReset();
    mocks.deleteConversation.mockReset();
  });

  it("快速切换入口：先发的旧响应后到也不覆盖新入口的列表与选中会话", async () => {
    const feature = ref<AiConsoleFeature>("docs");
    const ctx = useAiConversations({
      t: ((key: string) => key) as never,
      feature
    });
    // 两次列表请求分别受控：旧入口的响应最后才到
    const resolvers: Array<(value: unknown) => void> = [];
    mocks.conversations.mockImplementation(
      () => new Promise(resolve => resolvers.push(resolve))
    );

    const stale = ctx.loadList();
    feature.value = "nl";
    const latest = ctx.loadList();
    expect(mocks.conversations).toHaveBeenCalledTimes(2);

    resolvers[1](listOf(["nl-1"]));
    await latest;
    expect(ctx.conversations.value.map(item => item.id)).toEqual(["nl-1"]);
    expect(ctx.currentId.value).toBe("nl-1");

    resolvers[0](listOf(["docs-1"]));
    await stale;
    expect(ctx.conversations.value.map(item => item.id)).toEqual(["nl-1"]);
    expect(ctx.currentId.value).toBe("nl-1");
    expect(ctx.loadingList.value).toBe(false);
  });

  it("新建会话：双击只提交一次（不建出两个空会话）", async () => {
    const ctx = build();
    let resolveCreate!: (value: unknown) => void;
    mocks.saveConversation.mockImplementation(
      () => new Promise(resolve => (resolveCreate = resolve))
    );
    mocks.conversations.mockResolvedValue(listOf(["c-1"]));

    const first = ctx.create();
    const second = await ctx.create();
    expect(second).toBe(false);
    expect(mocks.saveConversation).toHaveBeenCalledTimes(1);

    resolveCreate({ code: 1000, data: { id: "c-1" } });
    expect(await first).toBe(true);
    expect(ctx.currentId.value).toBe("c-1");
  });

  it("新建会话业务失败：提示且保持原选中会话", async () => {
    const ctx = build();
    mocks.conversations.mockResolvedValue(listOf(["c-1"]));
    await ctx.loadList();
    mocks.saveConversation.mockResolvedValue({ code: 1001, detail: "" });

    expect(await ctx.create()).toBe(false);
    expect(ctx.currentId.value).toBe("c-1");
  });
});
