import { mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  stats: { current: null as unknown },
  t: vi.fn((key: string) => key)
}));

vi.mock("vue-i18n", () => ({
  useI18n: () => ({ t: mocks.t, te: () => true })
}));
vi.mock("@/router/utils", () => ({
  hasAuth: (code: string) => code === "list:SecurityCaptchaStats"
}));
vi.mock("../utils/useCaptchaData", async () => {
  const { ref } = await import("vue");
  return {
    useCaptchaData: () => ({
      api: {},
      auth: {},
      stats: ref(mocks.stats.current),
      statsLoading: ref(false),
      statsError: ref(""),
      hours: ref(24),
      canViewStats: true,
      loadStats: vi.fn(),
      changeWindow: vi.fn()
    })
  };
});

import CaptchaDataSetting from "./CaptchaDataSetting.vue";

const statsPayload = (policy?: Record<string, unknown>) => ({
  window_hours: 24,
  generated_at: 0,
  ...(policy === undefined ? {} : { policy }),
  summary: {
    challenge: 1,
    verify: 1,
    verify_passed: 1,
    verify_failed: 0,
    consume: 1,
    pass_rate: 1,
    deny: 0,
    deny_rate: 0,
    latency_p50: 10
  },
  by_type: [],
  by_asset: [],
  by_decision: [],
  risk_distribution: [],
  top_reasons: [],
  top_ips: [],
  top_fingerprints: [],
  top_ua: [],
  trend: [],
  telemetry: {}
});

const mountSetting = () => mount(CaptchaDataSetting);

describe("验证码数据大盘：policy 字段被裁剪时降级展示", () => {
  it("policy 缺失：风险模式显示占位符，不渲染保留天数", () => {
    mocks.stats.current = statsPayload();
    const wrapper = mountSetting();

    const mode = wrapper.find('[data-testid="captcha-data-mode"]');
    expect(mode.exists()).toBe(true);
    expect(mode.text()).toBe("settingCaptcha.dataRiskMode: -");
    expect(wrapper.text()).not.toContain("undefined");
    expect(
      wrapper.find('[data-testid="captcha-data-retention"]').exists()
    ).toBe(false);
    expect(mocks.t).not.toHaveBeenCalledWith(
      "settingCaptcha.dataRetention",
      expect.anything()
    );
  });

  it("policy 完整：仍按接口值展示风险模式与保留天数", () => {
    mocks.stats.current = statsPayload({
      risk_mode: "loose",
      retention_days: 30,
      thresholds: { allow: 10, light: 20, hard: 30, deny: 40 }
    });
    const wrapper = mountSetting();

    expect(wrapper.find('[data-testid="captcha-data-mode"]').text()).toBe(
      "settingCaptcha.dataRiskMode: loose"
    );
    expect(wrapper.find('[data-testid="captcha-data-retention"]').text()).toBe(
      "settingCaptcha.dataRetention"
    );
    expect(mocks.t).toHaveBeenCalledWith("settingCaptcha.dataRetention", {
      days: 30
    });
  });
});
