import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, KeepAlive, ref, type Ref } from "vue";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import type { AiConsoleFeature } from "@/api/ai/ai";

const mocks = vi.hoisted(() => ({
  route: { query: {} as Record<string, unknown> },
  // 与真路由同构：replace 后 route.query 立即反映新值（?q 被清掉后不再重复预填）
  replace: vi.fn()
}));

vi.mock("vue-router", () => ({
  useRoute: () => mocks.route,
  useRouter: () => ({
    replace: (location: { query: Record<string, unknown> }) => {
      mocks.replace(location);
      mocks.route.query = { ...location.query };
    },
    push: vi.fn()
  })
}));

import { useAiAskQuery } from "./useAiAskQuery";

enableAutoUnmount(afterEach);

/** 命令面板「问 AI」经 ?q= 进入：切到问答入口并预填 */
const buildHost = (deps: {
  feature: Ref<AiConsoleFeature>;
  canAsk: Ref<boolean>;
  loadStatus: () => void;
}) => {
  let ctx!: ReturnType<typeof useAiAskQuery>;
  const Inner = defineComponent({
    name: "AiAskQueryHost",
    setup() {
      ctx = useAiAskQuery({
        feature: deps.feature,
        canAsk: computed(() => deps.canAsk.value),
        loadStatus: deps.loadStatus
      });
      return () => null;
    }
  });
  return { Inner, state: () => ctx };
};

describe("useAiAskQuery 的 ?q= 消费", () => {
  beforeEach(() => {
    mocks.route.query = {};
    mocks.replace.mockReset();
  });

  it("携带 ?q= 进入：切到问答入口、预填并清掉 URL 参数", async () => {
    mocks.route.query = { q: "  如何配置组织架构  " };
    const feature = ref<AiConsoleFeature>("nl");
    const loadStatus = vi.fn();
    const { Inner, state } = buildHost({
      feature,
      canAsk: ref(true),
      loadStatus
    });

    mount(Inner);
    await flushPromises();

    expect(loadStatus).toHaveBeenCalledTimes(1);
    expect(feature.value).toBe("docs");
    expect(state().askPayload.value).toEqual({
      seq: 1,
      text: "如何配置组织架构"
    });
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    expect(mocks.replace.mock.calls[0][0].query.q).toBeUndefined();
  });

  it("无 ?q= 时不消费也不改 URL", async () => {
    const feature = ref<AiConsoleFeature>("nl");
    const { Inner, state } = buildHost({
      feature,
      canAsk: ref(true),
      loadStatus: vi.fn()
    });

    mount(Inner);
    await flushPromises();

    expect(state().askPayload.value).toBeNull();
    expect(feature.value).toBe("nl");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("空白 ?q= 视为无问题", async () => {
    mocks.route.query = { q: "   " };
    const { Inner, state } = buildHost({
      feature: ref<AiConsoleFeature>("docs"),
      canAsk: ref(true),
      loadStatus: vi.fn()
    });

    mount(Inner);
    await flushPromises();

    expect(state().askPayload.value).toBeNull();
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("无问答权限时即使带 ?q= 也不预填", async () => {
    mocks.route.query = { q: "如何配置" };
    const feature = ref<AiConsoleFeature>("nl");
    const { Inner, state } = buildHost({
      feature,
      canAsk: ref(false),
      loadStatus: vi.fn()
    });

    mount(Inner);
    await flushPromises();

    expect(state().askPayload.value).toBeNull();
    expect(feature.value).toBe("nl");
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it("keep-alive 切回时重新拉状态；已清理的 ?q 不重复预填，再次带上时 seq 递增", async () => {
    mocks.route.query = { q: "如何配置" };
    const loadStatus = vi.fn();
    const { Inner, state } = buildHost({
      feature: ref<AiConsoleFeature>("docs"),
      canAsk: ref(true),
      loadStatus
    });
    const Shell = defineComponent({
      props: { show: { type: Boolean, default: true } },
      setup(props) {
        return () =>
          h(KeepAlive, null, {
            default: () => (props.show ? h(Inner) : null)
          });
      }
    });

    const wrapper = mount(Shell);
    await flushPromises();
    // 首挂载 mounted 与 activated 都会跑一遍消费，但 URL 已清理：只预填一次
    expect(state().askPayload.value?.seq).toBe(1);
    expect(mocks.replace).toHaveBeenCalledTimes(1);
    const afterMount = loadStatus.mock.calls.length;
    expect(afterMount).toBeGreaterThanOrEqual(1);

    await wrapper.setProps({ show: false });
    await wrapper.setProps({ show: true });
    await flushPromises();
    expect(loadStatus.mock.calls.length).toBeGreaterThan(afterMount);

    // 命令面板再次「问 AI」：同一个问题也要重新预填
    mocks.route.query = { q: "如何配置" };
    await wrapper.setProps({ show: false });
    await wrapper.setProps({ show: true });
    await flushPromises();
    expect(state().askPayload.value?.seq).toBe(2);
  });
});
