import { mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ElAlert,
  ElButton,
  ElEmpty,
  ElProgress,
  ElRadioButton,
  ElRadioGroup
} from "element-plus";

/**
 * 观测面板状态分流：失败（可重试）/ 无用量 / 就绪三态互不混淆。
 * 接口层替身 + 真实 useAiUsage：两者合起来才是面板真正消费的链路。
 */

const { usageMock } = vi.hoisted(() => ({ usageMock: vi.fn() }));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/plugins/echarts", () => ({ loadEcharts: vi.fn() }));
vi.mock("@/api/ai/ai", () => ({
  aiAssistantApi: { usage: usageMock }
}));

import AiObservabilityPanel from "../AiObservabilityPanel.vue";

const summary = (overrides: Record<string, unknown> = {}) => ({
  days: 7,
  total_calls: 12,
  total_tokens: 1024,
  failed: 1,
  success: 11,
  success_rate: 91.7,
  avg_latency_ms: 300,
  p95_latency_ms: 800,
  latency_samples: 12,
  by_day: [],
  by_profile: [],
  by_model: [],
  top_users: [],
  quota: { concurrent_streams: 20 },
  stream_slots: 1,
  ...overrides
});

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const mountPanel = () =>
  mount(AiObservabilityPanel, {
    global: {
      components: {
        ElAlert,
        ElButton,
        ElEmpty,
        ElProgress,
        ElRadioButton,
        ElRadioGroup
      },
      // 面板根节点用 v-loading：单测不装配 Element Plus 指令
      directives: { loading: { mounted: () => undefined } }
    }
  });

beforeEach(() => {
  usageMock.mockReset();
  usageMock.mockResolvedValue({ code: 1000, data: summary() });
});

describe("AiObservabilityPanel 状态分流", () => {
  it("请求失败且无数据：给错误态与重试入口，不落「暂无用量数据」", async () => {
    usageMock.mockResolvedValue(null);
    const wrapper = mountPanel();
    await flush();
    await wrapper.vm.$nextTick();

    const error = wrapper.find('[data-testid="ai-usage-error"]');
    expect(error.exists()).toBe(true);
    expect(wrapper.text()).not.toContain("aiConfig.dashboardEmpty");

    await error.findAllComponents(ElButton)[0].trigger("click");
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it("重试成功后回到就绪态（错误态与重试按钮一并消失）", async () => {
    usageMock.mockResolvedValueOnce(null);
    const wrapper = mountPanel();
    await flush();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('[data-testid="ai-usage-error"]').exists()).toBe(true);

    await wrapper
      .find('[data-testid="ai-usage-error"]')
      .find("button")
      .trigger("click");
    await flush();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-testid="ai-usage-error"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("aiConfig.usageCalls");
    wrapper.unmount();
  });

  it("成功但无用量：仍走空态（不误判为失败）", async () => {
    usageMock.mockResolvedValue({
      code: 1000,
      data: summary({ total_calls: 0 })
    });
    const wrapper = mountPanel();
    await flush();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-testid="ai-usage-error"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("aiConfig.dashboardEmpty");
    wrapper.unmount();
  });

  it("已有数据时同周期刷新失败：保留统计卡，不切成错误态", async () => {
    const wrapper = mountPanel();
    await flush();
    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toContain("aiConfig.usageCalls");

    // 同周期重拉（keep-alive 重访）失败：旧数据仍在，不清屏也不误报错误态
    usageMock.mockResolvedValueOnce(null);
    wrapper.findComponent(ElRadioGroup).vm.$emit("change", 7);
    await flush();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-testid="ai-usage-error"]').exists()).toBe(false);
    expect(wrapper.text()).toContain("aiConfig.usageCalls");
    wrapper.unmount();
  });
});
