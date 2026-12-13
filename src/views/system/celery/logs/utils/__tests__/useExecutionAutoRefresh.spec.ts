import { mount } from "@vue/test-utils";
import { KeepAlive, defineComponent, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EXECUTION_AUTO_REFRESH_MS,
  useExecutionAutoRefresh
} from "../useExecutionAutoRefresh";

/** 执行历史自动刷新与 keep-alive 生命周期的联动 */

function mountPage() {
  const handleGetData = vi.fn();
  const tableRef = ref({ handleGetData });
  const Page = defineComponent({
    name: "TaskExecutionList",
    setup() {
      useExecutionAutoRefresh(tableRef, EXECUTION_AUTO_REFRESH_MS);
      return () => h("div");
    }
  });
  const visible = ref(true);
  const wrapper = mount(
    defineComponent({
      name: "Host",
      setup: () => () =>
        h(KeepAlive, null, {
          default: () => (visible.value ? h(Page) : h("i"))
        })
    })
  );
  return { wrapper, visible, handleGetData };
}

describe("执行历史自动刷新（keep-alive）", () => {
  beforeEach(() => {
    // 只伪造 interval 一族：nextTick 等其余逻辑保持真实
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("挂载即启动且只有一个定时器，按间隔刷新列表", async () => {
    const { wrapper, handleGetData } = mountPage();
    // mounted 与 activated 连续触发，不能叠加两个定时器
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(EXECUTION_AUTO_REFRESH_MS);
    expect(handleGetData).toHaveBeenCalledTimes(1);

    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("失活停表、回页恢复，不把刷新打到别的页面", async () => {
    const { visible, handleGetData, wrapper } = mountPage();
    await vi.advanceTimersByTimeAsync(EXECUTION_AUTO_REFRESH_MS);
    expect(handleGetData).toHaveBeenCalledTimes(1);

    // 切走（keep-alive 缓存页面）：deactivated 停表
    visible.value = false;
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(EXECUTION_AUTO_REFRESH_MS * 3);
    expect(handleGetData).toHaveBeenCalledTimes(1);

    // 回到页面：activated 重启
    visible.value = true;
    await nextTick();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(EXECUTION_AUTO_REFRESH_MS);
    expect(handleGetData).toHaveBeenCalledTimes(2);

    wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
