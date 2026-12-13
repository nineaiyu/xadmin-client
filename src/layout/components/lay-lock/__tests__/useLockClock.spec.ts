import { mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLockClock } from "../useLockClock";

const mounted: VueWrapper[] = [];

/** 在组件作用域里装配时钟（onBeforeUnmount 清理需要组件实例） */
function setup() {
  const locked = ref(false);
  let api!: ReturnType<typeof useLockClock>;
  const wrapper = mount(
    defineComponent({
      setup() {
        api = useLockClock(() => locked.value);
        return () => h("div");
      }
    })
  );
  mounted.push(wrapper);
  return { locked, now: () => api.now.value.getTime() };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount());
  vi.useRealTimers();
});

describe("锁屏时钟：随锁屏状态启停", () => {
  it("未锁屏不常驻定时器，时间也不跳动", () => {
    const { now } = setup();

    expect(vi.getTimerCount()).toBe(0);
    const frozen = now();
    vi.advanceTimersByTime(5000);

    expect(now()).toBe(frozen);
  });

  it("锁屏期间按秒走时", async () => {
    const { locked, now } = setup();

    locked.value = true;
    await nextTick();
    expect(vi.getTimerCount()).toBe(1);

    const started = now();
    vi.advanceTimersByTime(3000);

    expect(now()).toBe(started + 3000);
  });

  it("解锁后停止走时并清掉定时器", async () => {
    const { locked, now } = setup();
    locked.value = true;
    await nextTick();
    vi.advanceTimersByTime(1000);

    locked.value = false;
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);

    const stopped = now();
    vi.advanceTimersByTime(5000);
    expect(now()).toBe(stopped);
  });

  it("锁屏中卸载组件不留悬挂定时器", async () => {
    const { locked } = setup();
    locked.value = true;
    await nextTick();
    expect(vi.getTimerCount()).toBe(1);

    mounted.splice(0).forEach(wrapper => wrapper.unmount());

    expect(vi.getTimerCount()).toBe(0);
  });
});
