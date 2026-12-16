import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiStatus } from "@/api/ai/ai";

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  tools: vi.fn(),
  message: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: { status: mocks.status, tools: mocks.tools }
}));

import { useAiConsoleStatus } from "./useAiConsoleStatus";

const statusOf = (enabled: boolean, chunks = 0) => ({
  code: 1000,
  data: { enabled, configured: enabled, chunks }
});

describe("useAiConsoleStatus 状态与工具清单", () => {
  beforeEach(() => {
    mocks.status.mockReset();
    mocks.tools.mockReset();
    mocks.message.mockReset();
  });

  it("状态与工具清单并行拉取并各自落值", async () => {
    mocks.status.mockResolvedValue(statusOf(true, 8));
    mocks.tools.mockResolvedValue({
      code: 1000,
      data: { action_enabled: true, tools: [{ name: "run" }] }
    });

    const ctx = useAiConsoleStatus({ canExecute: () => true });
    await ctx.loadStatus();

    expect(ctx.status.value?.chunks).toBe(8);
    expect(ctx.tools.value?.tools).toHaveLength(1);
    expect(ctx.statusFailed.value).toBe(false);
    expect(ctx.toolsFailed.value).toBe(false);
  });

  it("工具清单加载失败且无缓存时标记失败并提示重试", async () => {
    mocks.status.mockResolvedValue(statusOf(true));
    mocks.tools.mockRejectedValue(new Error("boom"));

    const ctx = useAiConsoleStatus({ canExecute: () => true });
    await ctx.loadStatus();

    expect(ctx.status.value).not.toBeNull();
    expect(ctx.toolsFailed.value).toBe(true);
    expect(mocks.message).toHaveBeenCalledWith("ai.toolsLoadFailed", {
      type: "warning"
    });
  });

  it("无指令执行权限时不请求工具清单", async () => {
    mocks.status.mockResolvedValue(statusOf(true));

    const ctx = useAiConsoleStatus({ canExecute: () => false });
    await ctx.loadStatus();

    expect(mocks.tools).not.toHaveBeenCalled();
    expect(ctx.toolsFailed.value).toBe(false);
  });

  it("状态拉取失败且无缓存时给出错误态", async () => {
    mocks.status.mockRejectedValue(new Error("boom"));

    const ctx = useAiConsoleStatus({ canExecute: () => false });
    await ctx.loadStatus();

    expect(ctx.status.value).toBeNull();
    expect(ctx.statusFailed.value).toBe(true);
  });

  it("keep-alive 重复激活：先发的旧响应后到也不回写状态", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    mocks.status.mockImplementation(
      () => new Promise(resolve => resolvers.push(resolve))
    );

    const ctx = useAiConsoleStatus({ canExecute: () => false });
    const stale = ctx.loadStatus();
    const latest = ctx.loadStatus();

    resolvers[1](statusOf(true, 5));
    await latest;
    expect(ctx.status.value?.chunks).toBe(5);

    resolvers[0]({ code: 1000, data: { enabled: false, chunks: 0 } });
    await stale;
    expect(ctx.status.value?.chunks).toBe(5);
    expect((ctx.status.value as AiStatus).enabled).toBe(true);
  });
});
