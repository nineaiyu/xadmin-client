import { describe, expect, it, vi, beforeEach } from "vitest";
import { defineComponent, nextTick } from "vue";
import { mount } from "@vue/test-utils";

const mocks = vi.hoisted(() => ({
  stats: vi.fn(),
  hasAuth: vi.fn(() => true)
}));

vi.mock("@/api/system/settings", () => ({
  settingsCaptchaLogApi: {},
  settingsCaptchaStatsApi: { stats: mocks.stats }
}));
vi.mock("@/components/RePlusPage", () => ({
  defineListPage: () => ({ auth: {} })
}));
vi.mock("@/router/utils", () => ({ hasAuth: mocks.hasAuth }));

import { useCaptchaData } from "./useCaptchaData";

type StatsPayload = Awaited<ReturnType<typeof mocks.stats>>;

const statsPayload = (challenge: number) => ({
  code: 1000,
  data: {
    summary: { challenge, verify: 0, pass_rate: 0, consume: 0, deny_rate: 0 },
    policy: {},
    risk_distribution: [],
    by_type: [],
    by_asset: [],
    by_decision: [],
    trend: []
  }
});

/** 组合式函数内含 onMounted：挂到宿主组件里运行，才能覆盖首次加载 */
const mountHost = () => {
  let api!: ReturnType<typeof useCaptchaData>;
  const Host = defineComponent({
    setup() {
      api = useCaptchaData();
      return () => null;
    }
  });
  const wrapper = mount(Host);
  return { api, wrapper };
};

const challengeOf = (api: ReturnType<typeof useCaptchaData>) =>
  (api.stats.value?.summary as { challenge?: number } | undefined)?.challenge;

describe("useCaptchaData 验证数据页统计", () => {
  beforeEach(() => {
    mocks.stats.mockReset();
    mocks.hasAuth.mockReset();
    mocks.hasAuth.mockReturnValue(true);
  });

  it("挂载即按默认 24 小时窗口取数", async () => {
    mocks.stats.mockResolvedValue(statsPayload(5));
    const { api } = mountHost();
    await nextTick();
    await Promise.resolve();

    expect(mocks.stats).toHaveBeenCalledWith(24);
    expect(challengeOf(api)).toBe(5);
    expect(api.statsLoading.value).toBe(false);
  });

  it("快速切换观测窗口：迟到的旧响应不覆盖新窗口结果", async () => {
    let resolveSlow!: (value: StatsPayload) => void;
    mocks.stats.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveSlow = resolve;
        })
    );
    const { api } = mountHost();
    await nextTick();
    await Promise.resolve();

    mocks.stats.mockResolvedValueOnce(statsPayload(168));
    api.changeWindow(168);
    await nextTick();
    await Promise.resolve();

    resolveSlow(statsPayload(24));
    await nextTick();
    await Promise.resolve();

    expect(api.hours.value).toBe(168);
    expect(challengeOf(api)).toBe(168);
    expect(api.statsLoading.value).toBe(false);
  });

  it("业务失败清空统计并给出可读错误", async () => {
    mocks.stats.mockResolvedValue({ code: 1001, detail: "无权查看" });
    const { api } = mountHost();
    await nextTick();
    await Promise.resolve();

    expect(api.stats.value).toBeNull();
    expect(api.statsError.value).toBe("无权查看");
  });

  it("无统计权限时不发请求也不残留 loading", async () => {
    mocks.hasAuth.mockReturnValueOnce(false);
    const { api } = mountHost();
    await nextTick();
    await Promise.resolve();

    expect(mocks.stats).not.toHaveBeenCalled();
    expect(api.statsLoading.value).toBe(false);
    expect(api.stats.value).toBeNull();
  });
});
