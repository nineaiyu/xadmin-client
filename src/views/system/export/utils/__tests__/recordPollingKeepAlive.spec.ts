import { mount } from "@vue/test-utils";
import { KeepAlive, defineComponent, h, nextTick, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RecordType } from "plus-pro-components";
import { useRecordProgressPolling } from "../recordPolling";

/** 进度轮询间隔（毫秒） */
const INTERVAL = 5000;

const running = { status: { value: "RUNNING" } } as RecordType;

/** 宿主页面：hook 需要组件上下文才能注册 activated / deactivated */
function mountExportPage() {
  const handleGetData = vi.fn();
  const tableRef = ref({
    dataList: [] as RecordType[],
    handleGetData
  });
  const Page = defineComponent({
    name: "ExportRecordPage",
    setup() {
      useRecordProgressPolling(tableRef);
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
  const setRows = async (rows: RecordType[]) => {
    tableRef.value.dataList = rows;
    await nextTick();
  };
  return { wrapper, visible, handleGetData, setRows };
}

describe("下载中心进度轮询（keep-alive）", () => {
  beforeEach(() => {
    // 只伪造 interval 一族：nextTick 等其余逻辑保持真实
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("失活停表、回页续上（数据未变，watch 不会补触发）", async () => {
    const ctx = mountExportPage();
    await ctx.setRows([running]);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(ctx.handleGetData).toHaveBeenCalledTimes(1);

    // 切走：keep-alive 缓存页面 → deactivated 停表
    ctx.visible.value = false;
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INTERVAL * 3);
    expect(ctx.handleGetData).toHaveBeenCalledTimes(1);

    // 回到页面：仍有进行中行，自动续上
    ctx.visible.value = true;
    await nextTick();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(ctx.handleGetData).toHaveBeenCalledTimes(2);

    ctx.wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("回页时已无进行中行则不再轮询", async () => {
    const ctx = mountExportPage();
    await ctx.setRows([running]);

    ctx.visible.value = false;
    await nextTick();
    ctx.visible.value = true;
    // 失活期间列表被别处刷新成终态（等价重新搜索后的落位）
    ctx.setRows([]);
    await nextTick();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(ctx.handleGetData).not.toHaveBeenCalled();
    ctx.wrapper.unmount();
  });
});
