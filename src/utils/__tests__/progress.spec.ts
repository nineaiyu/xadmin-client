import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 顶栏进度条（`src/utils/progress`）的可见行为守护。
 *
 * 该文件此前几乎未被单测覆盖（覆盖率报告里仅个位数行命中），而它承担路由守卫与
 * 请求拦截器共用的「起跑 / 递增 / 收尾」语义：起跑宽度取 minimum、trickle 自动
 * 递增有上限、done 的两段延时淡出与归零、set/inc 的 0~1 钳制、configure 的缺省
 * 合并，以及「设置面板关掉顶部进度条后 start 为空操作」这条开关语义。
 */

vi.mock("@/utils/preferences", () => ({
  readConfigurePreferences: vi.fn()
}));

const MINIMUM = 0.08;
const TRICKLE_SPEED = 200;

/**
 * 重新加载被测模块（进度条状态是模块级单例，跨用例必须隔离）。
 *
 * 先 `resetModules` 再导入——重置会换掉模块注册表，重置前拿到的
 * `readConfigurePreferences` 替身与被测模块实际消费的不是同一个实例。
 */
async function loadProgress(enabled: boolean | null = true) {
  vi.resetModules();
  const { readConfigurePreferences } = await import("@/utils/preferences");
  if (enabled !== null) {
    vi.mocked(readConfigurePreferences).mockReturnValue({
      transitionProgress: enabled
    });
  }
  const { default: api } = await import("@/utils/progress");
  return api;
}

function bar(): HTMLDivElement | null {
  return document.querySelector<HTMLDivElement>("#app-progress");
}

/** 进度条宽度（百分比数值）：实现按 status * 100 拼字符串，浮点尾差用近似断言 */
function widthPct(): number {
  return Number.parseFloat(
    bar()?.querySelector<HTMLDivElement>(".app-progress-bar")?.style.width ??
      "NaN"
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = "";
});

describe("顶部进度条", () => {
  it("start：按 minimum 起跑并自动递增", async () => {
    const api = await loadProgress();

    api.start();
    expect(bar()).not.toBeNull();
    expect(bar()?.style.opacity).toBe("1");
    expect(widthPct()).toBeCloseTo(MINIMUM * 100, 5);

    // 第一个 trickle tick：步长 = max(0.005, (0.9 - status) * 0.08)
    vi.advanceTimersByTime(TRICKLE_SPEED);
    const afterOneTick = widthPct();
    expect(afterOneTick).toBeGreaterThan(MINIMUM * 100);

    // 再推进若干 tick 仍继续增长（递增是滚动的，不是一次性 set）
    vi.advanceTimersByTime(TRICKLE_SPEED * 3);
    expect(widthPct()).toBeGreaterThan(afterOneTick);
  });

  it("done：推到 100%，两段延时后淡出并归零", async () => {
    const api = await loadProgress();
    api.start();

    api.done();
    expect(widthPct()).toBe(100);

    vi.advanceTimersByTime(200);
    expect(bar()?.style.opacity).toBe("0");
    // 淡出期间宽度保持 100%，第二段延时后才归零
    expect(widthPct()).toBe(100);

    vi.advanceTimersByTime(200);
    expect(widthPct()).toBe(0);
  });

  it("set / inc：数值钳制在 0~1，非法值按 0 处理", async () => {
    const api = await loadProgress();

    api.set(1.5);
    expect(widthPct()).toBe(100);
    api.set(-1);
    expect(widthPct()).toBe(0);
    // 非法输入（Number("abc") = NaN）不得写出 NaN%
    api.set(Number("abc"));
    expect(widthPct()).toBe(0);

    api.set(0.4);
    expect(widthPct()).toBeCloseTo(40, 5);
    api.inc();
    expect(widthPct()).toBeCloseTo(41, 5);
  });

  it("configure：合并缺省值，只覆盖传入项", async () => {
    const api = await loadProgress();

    expect(api.configure({ minimum: 0.5 })).toBe(api);
    api.start();
    expect(widthPct()).toBeCloseTo(50, 5);

    // 未覆盖项保留缺省：trickle 仍按 200ms 推进
    vi.advanceTimersByTime(TRICKLE_SPEED);
    expect(widthPct()).toBeGreaterThan(50);
  });

  it("开关关闭（transitionProgress=false）：start 不创建进度条，done 无害", async () => {
    const api = await loadProgress(false);

    api.start();
    expect(bar()).toBeNull();

    // 关闭态下 done 仍会被路由守卫 / 拦截器调用：不得抛错、不创建元素
    expect(() => api.done()).not.toThrow();
    expect(bar()).toBeNull();
  });
});
