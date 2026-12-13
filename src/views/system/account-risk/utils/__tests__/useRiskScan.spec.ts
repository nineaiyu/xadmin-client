import { flushPromises, mount } from "@vue/test-utils";
import { KeepAlive, defineComponent, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({ scan: vi.fn(), scanStatus: vi.fn() }));

vi.mock("@/utils/message", () => ({ message: vi.fn() }));

import { useRiskScan } from "../useRiskScan";

/** 巡检进度轮询（间隔 1s） */
const INTERVAL = 1000;

type ScanFn = () => Promise<void>;

/** 宿主页面：hook 需要组件上下文才能注册 activated / deactivated */
function mountRiskPage() {
  const handleGetData = vi.fn();
  const refreshStats = vi.fn();
  const tableRef = ref({ handleGetData });
  let scan!: ScanFn;
  const Page = defineComponent({
    name: "AccountRiskPage",
    setup() {
      scan = useRiskScan({
        t: ((key: string) => key) as never,
        api: apiMock as never,
        tableRef,
        refreshStats
      }).scan;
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
  return { wrapper, visible, handleGetData, refreshStats, scan: () => scan() };
}

describe("账号风险巡检轮询（keep-alive）", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    apiMock.scan.mockReset();
    apiMock.scanStatus.mockReset();
    apiMock.scan.mockResolvedValue({ code: 1000, data: { task_id: "t-1" } });
    apiMock.scanStatus.mockResolvedValue({
      code: 1000,
      data: { progress: 40, stage: "checking", status: "PENDING" }
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("失活暂停取进度，回页按同一任务号恢复（不取消服务端任务）", async () => {
    const ctx = mountRiskPage();

    await ctx.scan();
    // 投递成功即取一次进度
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(1);
    expect(apiMock.scanStatus).toHaveBeenLastCalledWith("t-1");

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(2);

    // 切走：停表，任务号保留
    ctx.visible.value = false;
    await nextTick();
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(2);

    // 回到页面：接着取同一任务
    ctx.visible.value = true;
    await nextTick();
    await flushPromises();
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(3);
    expect(apiMock.scanStatus).toHaveBeenLastCalledWith("t-1");

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(4);

    ctx.wrapper.unmount();
  });

  it("失活期间到达的响应不落位也不续表", async () => {
    let release!: (value: unknown) => void;
    apiMock.scanStatus.mockImplementation(
      () => new Promise(resolve => (release = resolve))
    );
    const ctx = mountRiskPage();

    await ctx.scan();
    ctx.visible.value = false;
    await nextTick();

    release({
      code: 1000,
      data: { progress: 90, stage: "done", status: "PENDING" }
    });
    await flushPromises();
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    // 暂停期间不再发起新的进度请求
    expect(apiMock.scanStatus).toHaveBeenCalledTimes(1);

    ctx.wrapper.unmount();
  });
});
