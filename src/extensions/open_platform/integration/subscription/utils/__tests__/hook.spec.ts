import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  events: vi.fn(),
  message: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/router/utils", () => ({
  hasAuth: () => true,
  usePageAuth: () => ({})
}));
vi.mock("@/extensions/open_platform/api/task/webhook", () => ({
  webhookSubscriptionApi: {
    events: mocks.events,
    create: vi.fn(),
    partialUpdate: vi.fn(),
    test: vi.fn()
  }
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => async () => true
}));
vi.mock("@/hooks/useMessageBox", () => ({
  useAlert: () => vi.fn(),
  closeMessageBox: vi.fn()
}));
vi.mock("@/components/RePlusPage", () => ({
  handleOperation: vi.fn(),
  formatPageColumns: (cols: unknown) => cols
}));

import { useWebhookSubscription } from "../hook";

/** 在宿主组件内装配 hook：目录拉取挂在 onMounted，直调不触发 */
function mountHook() {
  let store: ReturnType<typeof useWebhookSubscription> | null = null;
  const Host = defineComponent(() => {
    store = useWebhookSubscription();
    return () => null;
  });
  mount(Host);
  return store!;
}

describe("webhook 订阅事件目录加载", () => {
  it("目录拉取失败时一次性提示（事件标签回落原始 key 行为保留）", async () => {
    mocks.events.mockRejectedValue(new Error("network down"));
    mountHook();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledWith("webhook.eventsLoadFailed", {
      type: "warning"
    });
  });

  it("目录加载成功不提示", async () => {
    mocks.events.mockResolvedValue({
      code: 1000,
      data: [{ key: "user.created", label: "用户创建" }]
    });
    mountHook();
    await flushPromises();

    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("失败暴露失败态，重试成功后清标记并回填候选", async () => {
    mocks.events.mockRejectedValueOnce(new Error("network down"));
    const store = mountHook();
    await flushPromises();

    expect(store.eventsFailed.value).toBe(true);
    expect(store.events.value).toEqual([]);

    mocks.events.mockResolvedValueOnce({
      code: 1000,
      data: [{ key: "user.created", label: "用户创建" }]
    });
    await store.reloadEvents();

    expect(store.eventsFailed.value).toBe(false);
    expect(store.events.value).toEqual([
      { key: "user.created", label: "用户创建" }
    ]);
  });

  it("重试仍失败：保留上一次成功的目录，仅标记失败", async () => {
    mocks.events.mockResolvedValueOnce({
      code: 1000,
      data: [{ key: "user.created", label: "用户创建" }]
    });
    const store = mountHook();
    await flushPromises();
    expect(store.eventsFailed.value).toBe(false);

    mocks.events.mockResolvedValueOnce({ code: 500 });
    await store.reloadEvents();

    expect(store.eventsFailed.value).toBe(true);
    // 已选值对应的标签不清空（失败不得影响已有订阅的事件展示）
    expect(store.events.value).toEqual([
      { key: "user.created", label: "用户创建" }
    ]);
  });
});
