import { enableAutoUnmount, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";

import ReNormalCountTo from "../src/normal";
import { reducedMotion, stubFrames } from "./countToFrames";

/** 挂载数字滚动组件；duration 100，线性取值便于按进度口算 */
const mountCountTo = (props: Record<string, unknown> = {}) =>
  mount(ReNormalCountTo, {
    props: { startVal: 0, endVal: 100, duration: 100, ...props }
  });

/** 挂载后按给定时间戳逐帧推进（每次用独立的帧队列），返回组件 */
const play = async (
  props: Record<string, unknown>,
  ...timestamps: number[]
) => {
  const frames = stubFrames();
  const wrapper = mountCountTo(props);
  for (const timestamp of timestamps) await frames.step(timestamp);
  return wrapper;
};

describe("ReNormalCountTo 逐帧取值", () => {
  enableAutoUnmount(afterEach);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("首帧停在起始值，之后按进度线性推进", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({ useEasing: false });
    expect(wrapper.text()).toBe("0");

    await frames.step(1000);
    expect(wrapper.text()).toBe("0");

    await frames.step(1050);
    expect(wrapper.text()).toBe("50");
    expect(wrapper.emitted("finished")).toBeUndefined();
  });

  it("默认缓动是指数减速：过半时已接近终值", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo();

    await frames.step(1000);
    await frames.step(1050);

    // 线性为 50；指数缓动 (1 − 2^−5) × 100 × 1024 / 1023 ≈ 97
    expect(wrapper.text()).toBe("97");
  });

  it("自定义 easingFn 参与求值", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({
      easingFn: (t: number, b: number, c: number, d: number) =>
        b + c * (t / d) * 0.1
    });

    await frames.step(1000);
    await frames.step(1050);

    expect(wrapper.text()).toBe("5");
  });

  it("倒数：从大数向小数推进", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({
      startVal: 100,
      endVal: 0,
      useEasing: false
    });

    await frames.step(1000);
    expect(wrapper.text()).toBe("100");

    await frames.step(1050);
    expect(wrapper.text()).toBe("50");
  });

  it("越过终值的取值被夹回终值（递增与倒数两个方向）", async () => {
    const overshoot = () => 999;

    // 递增：缓动值 999 被夹到终值 100
    expect((await play({ easingFn: overshoot }, 1000, 1050)).text()).toBe(
      "100"
    );
    // 倒数：起点减去 999 为负，被夹到终值 0
    expect(
      (
        await play(
          { startVal: 100, endVal: 0, easingFn: overshoot },
          1000,
          1050
        )
      ).text()
    ).toBe("0");
  });

  it("进度到达时长后落定终值：callback 与 finished 各发一次，不再排帧", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({ useEasing: false, decimals: 1 });

    await frames.step(1000);
    await frames.step(1100);

    expect(wrapper.text()).toBe("100.0");
    expect(wrapper.emitted("callback")).toEqual([[]]);
    expect(wrapper.emitted("finished")).toEqual([[]]);
    expect(frames.pending()).toBe(0);
  });

  it("起止值变化时自动重播：旧帧被取消，下一帧从新起点起算", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({ useEasing: false });
    await frames.step(1000);
    await frames.step(1050);
    expect(wrapper.text()).toBe("50");

    await wrapper.setProps({ startVal: 40, endVal: 140 });
    // 重播只登记新帧：显示值要到下一帧才回到新起点
    expect(frames.pending()).toBe(1);
    expect(wrapper.text()).toBe("50");

    await frames.step(3000);
    expect(wrapper.text()).toBe("40");
    await frames.step(3050);
    expect(wrapper.text()).toBe("90");
    expect(wrapper.emitted("started")).toEqual([[], []]);
  });

  it("autoplay 关闭时不启动：停在起始值、没有在途帧", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo({ autoplay: false, startVal: 7 });

    await wrapper.vm.$nextTick();
    expect(wrapper.text()).toBe("7");
    expect(frames.pending()).toBe(0);
    expect(wrapper.emitted("started")).toBeUndefined();
    expect(wrapper.emitted("mounted")).toEqual([[]]);
  });

  it("卸载时取消在途的动画帧", async () => {
    const frames = stubFrames();
    const wrapper = mountCountTo();
    expect(frames.pending()).toBe(1);

    wrapper.unmount();

    expect(cancelAnimationFrame).toHaveBeenCalledWith(1);
    expect(frames.pending()).toBe(0);
  });
});

describe("ReNormalCountTo 格式化", () => {
  it("小数位：不足补零、超出按 toFixed 舍入", () => {
    const show = (startVal: number, decimals: number) =>
      mountCountTo({
        autoplay: false,
        startVal,
        endVal: startVal,
        decimals
      }).text();

    expect(show(5, 2)).toBe("5.00");
    expect(show(1.234, 2)).toBe("1.23");
    expect(show(1.236, 2)).toBe("1.24");
    expect(show(1234.6, 0)).toBe("1,235");
  });

  it("小数点符号与千分位分隔符可配；分隔符为空或为数字时不分组", () => {
    const show = (props: Record<string, unknown>) =>
      mountCountTo({
        autoplay: false,
        startVal: 1234567.891,
        endVal: 1234567.891,
        ...props
      }).text();

    expect(show({ decimals: 2, decimal: "," })).toBe("1,234,567,89");
    expect(show({ decimals: 2, separator: "" })).toBe("1234567.89");
    expect(show({ decimals: 0, separator: 0 })).toBe("1234568");
    expect(show({ decimals: 0, separator: " " })).toBe("1 234 568");
  });

  it("前后缀拼在数字两侧", () => {
    const wrapper = mountCountTo({
      autoplay: false,
      startVal: 1234,
      endVal: 1234,
      decimals: 2,
      prefix: "$",
      suffix: " 元"
    });

    expect(wrapper.text()).toBe("$1,234.00 元");
  });
});

describe("ReNormalCountTo 渲染", () => {
  it("颜色与字号来自 props，数字使用等宽数位", () => {
    const wrapper = mountCountTo({
      autoplay: false,
      color: "red",
      fontSize: "20px"
    });

    expect(wrapper.attributes("style")).toContain("color: red");
    expect(wrapper.attributes("style")).toContain("font-size: 20px");
    expect(wrapper.attributes("style")).toContain(
      "font-variant-numeric: tabular-nums"
    );
  });

  it("未指定颜色与字号时不输出对应样式", () => {
    const wrapper = mountCountTo({ autoplay: false });

    expect(wrapper.attributes("style")).not.toContain("color");
    expect(wrapper.attributes("style")).not.toContain("font-size");
  });

  it("减弱动效偏好：跳过动画，首帧即落定终值", async () => {
    vi.spyOn(window, "matchMedia").mockReturnValue(reducedMotion());
    const frames = stubFrames();
    const wrapper = mountCountTo({ startVal: 0, endVal: 100 });

    await frames.step(1000);

    expect(wrapper.text()).toBe("100");
    expect(wrapper.emitted("finished")).toEqual([[]]);
    expect(frames.pending()).toBe(0);
  });
});
