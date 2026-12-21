import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, KeepAlive, nextTick, ref } from "vue";
import { useAiUsage } from "./useAiUsage";

const { usageMock } = vi.hoisted(() => ({ usageMock: vi.fn() }));

vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: { usage: usageMock }
}));

/** 在真实组件实例内挂载 hook（onMounted/onActivated 需要生命周期上下文） */
function mountHook(days?: number) {
  let api: ReturnType<typeof useAiUsage> | null = null;
  const Comp = defineComponent({
    setup() {
      api = useAiUsage(days);
      return () => h("div");
    }
  });
  const app = createApp(Comp);
  app.mount(document.createElement("div"));
  return { api: api!, unmount: () => app.unmount() };
}

/**
 * 挂进 KeepAlive 的宿主（与页面真实场景同构）：首挂载会连续触发
 * mounted 与 activated，`show` 切换模拟离开 / 返回页面。
 */
function mountKeepAliveHook() {
  const show = ref(true);
  const host = document.createElement("div");
  const Probe = defineComponent({
    name: "UsageProbe",
    setup() {
      useAiUsage();
      return () => h("div");
    }
  });
  const Root = defineComponent({
    name: "UsageKeepAliveHost",
    setup() {
      return () =>
        h(KeepAlive, null, {
          default: () => (show.value ? h(Probe) : null)
        });
    }
  });
  const app = createApp(Root);
  app.mount(host);
  return {
    unmount: () => app.unmount(),
    async deactivate() {
      show.value = false;
      await nextTick();
    },
    async activate() {
      show.value = true;
      await nextTick();
    }
  };
}

const summary = {
  days: 7,
  total_calls: 12,
  total_tokens: 1024,
  failed: 2,
  success: 10,
  success_rate: 83.3,
  avg_latency_ms: 320,
  p95_latency_ms: 900,
  latency_samples: 12,
  by_day: [],
  by_feature: [],
  by_track: [],
  by_profile: [],
  by_model: [],
  top_users: [],
  quota: { daily_calls: 0, daily_tokens: 0, concurrent_streams: 20 },
  stream_slots: 1
};

/** 等一个宏任务：让挂载时的异步 loadUsage（await）落定 */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

beforeEach(() => {
  usageMock.mockReset();
  usageMock.mockResolvedValue({ code: 1000, data: summary });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useAiUsage", () => {
  it("挂载即拉取一次，缺省周期 7 天", async () => {
    const { api } = mountHook();
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);
    expect(usageMock).toHaveBeenCalledWith(7);
    expect(api.usage.value?.total_calls).toBe(12);
    expect(api.failed.value).toBe(false);
  });

  it("keep-alive 首挂载只打一次聚合接口", async () => {
    const live = mountKeepAliveHook();
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);

    // 离开再返回：latest 用量仍要重拉，守卫不能把二次进入也吞掉
    await live.deactivate();
    await live.activate();
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(2);
    live.unmount();
  });

  it("首次请求失败：失败标记置位且无数据（供面板区分「加载失败」与「无用量」）", async () => {
    usageMock.mockResolvedValueOnce(null);
    const { api } = mountHook();
    await flush();

    expect(api.failed.value).toBe(true);
    expect(api.usage.value).toBeNull();
    expect(api.loading.value).toBe(false);
  });

  it("失败后重试成功：失败标记复位", async () => {
    usageMock.mockResolvedValueOnce(null);
    const { api } = mountHook();
    await flush();
    expect(api.failed.value).toBe(true);

    usageMock.mockResolvedValueOnce({ code: 1000, data: summary });
    await api.loadUsage();

    expect(api.failed.value).toBe(false);
    expect(api.usage.value?.total_calls).toBe(12);
  });

  it("显式周期入参透传（30 天）", async () => {
    const { api } = mountHook(30);
    await flush();
    expect(usageMock).toHaveBeenCalledWith(30);
    expect(api.usageDays.value).toBe(30);
  });

  it("切换周期只按新值重拉一次（单数据源口径）", async () => {
    const { api } = mountHook();
    await flush();
    await api.loadUsageWithDays(30);
    expect(usageMock).toHaveBeenLastCalledWith(30);
    expect(usageMock).toHaveBeenCalledTimes(2);
    expect(api.usageDays.value).toBe(30);
  });

  it("初始周期失败保留已渲染数据（重访刷新失败不打成空态）", async () => {
    const { api } = mountHook();
    await flush();
    expect(api.usage.value).not.toBeNull();

    usageMock.mockResolvedValue(null);
    await api.loadUsage();
    expect(api.usage.value).not.toBeNull();
    // 保留旧数据的同时仍标记失败：面板据此给出可重试的提示，而非静默停留在旧值
    expect(api.failed.value).toBe(true);
  });

  it("切换周期失败清空，避免旧周期数据挂在新周期标题下", async () => {
    const { api } = mountHook();
    await flush();
    expect(api.usage.value).not.toBeNull();

    usageMock.mockResolvedValue(null);
    await api.loadUsageWithDays(30);
    expect(api.usage.value).toBeNull();
  });

  it("加载中状态在请求前后正确翻转", async () => {
    let resolve: (value: unknown) => void = () => undefined;
    usageMock.mockReturnValue(new Promise(r => (resolve = r)));
    const { api } = mountHook();
    expect(api.loading.value).toBe(true);
    resolve({ code: 1000, data: summary });
    await flush();
    expect(api.loading.value).toBe(false);
  });

  it("快速切换周期：迟到的旧周期响应不覆盖新周期数据", async () => {
    const { api } = mountHook();
    await flush();

    let resolveSlow: (value: unknown) => void = () => undefined;
    usageMock.mockReturnValueOnce(
      new Promise(r => {
        resolveSlow = r;
      })
    );
    void api.loadUsageWithDays(30); // 30 天请求挂起
    await flush();

    const latest = { ...summary, days: 7, total_calls: 7 };
    usageMock.mockResolvedValueOnce({ code: 1000, data: latest });
    await api.loadUsageWithDays(7);

    resolveSlow({
      code: 1000,
      data: { ...summary, days: 30, total_calls: 30 }
    });
    await flush();

    expect(api.usageDays.value).toBe(7);
    expect(api.usage.value?.total_calls).toBe(7);
    expect(api.loading.value).toBe(false);
  });
});
