// 必须位于首行：先登记环境替身，再加载夹具
import "./recordCenterMocks";
import type { RecordType } from "plus-pro-components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountCenter, unmountAll } from "./recordCenterHarness";

/** 一行记录：状态为 { value } 形态（DictChoiceField 序列化结果） */
const row = (value: string): RecordType => ({ status: { value } });

const RUNNING = row("RUNNING");
const PENDING = row("PENDING");
/** 终态行：成功 / 失败 / 已撤销 */
const DONE = [row("SUCCESS"), row("FAILURE"), row("REVOKED")];

/** 轮询间隔（毫秒） */
const INTERVAL = 5000;

describe("下载中心进度轮询", () => {
  beforeEach(() => {
    // 只伪造 interval 一族：其余计时器保持真实
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    unmountAll();
    vi.useRealTimers();
  });

  it("列表出现进行中行（RUNNING / PENDING）时按 5 秒轮询，复用列表取数且不传参", async () => {
    const pane = await mountCenter();
    expect(vi.getTimerCount()).toBe(0);

    await pane.setRows([RUNNING, row("SUCCESS")]);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
    // 不传参 = 沿用当前搜索 / 分页条件
    expect(pane.handleGetData).toHaveBeenCalledWith();

    await vi.advanceTimersByTimeAsync(INTERVAL - 1);
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(pane.handleGetData).toHaveBeenCalledTimes(2);
  });

  it("等待中的记录同样算进行中", async () => {
    const pane = await mountCenter();

    await pane.setRows([PENDING]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("状态兼容历史纯字符串形态", async () => {
    const pane = await mountCenter();

    await pane.setRows([{ status: "RUNNING" }]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it("没有进行中行时不轮询", async () => {
    const pane = await mountCenter();

    await pane.setRows(DONE);
    expect(vi.getTimerCount()).toBe(0);

    await pane.setRows([]);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });

  it("进行中行全部到达终态后停止轮询", async () => {
    const pane = await mountCenter();
    await pane.setRows([RUNNING, PENDING]);

    // 轮询重拉后数据落位：已无进行中行
    await pane.setRows(DONE);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });

  it("数据多次落位不叠加计时器", async () => {
    const pane = await mountCenter();

    await pane.setRows([RUNNING]);
    await pane.setRows([PENDING]);
    await pane.setRows([RUNNING, PENDING]);

    expect(vi.getTimerCount()).toBe(1);
  });

  it("页签不可见时跳过本轮，回到前台后恢复", async () => {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    const pane = await mountCenter();
    await pane.setRows([RUNNING]);

    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(pane.handleGetData).not.toHaveBeenCalled();

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
  });

  it("轮询重拉后已无进行中行：下一轮自行停止", async () => {
    const pane = await mountCenter();
    await pane.setRows([RUNNING]);

    // 取数入口把数据换成终态（等价列表刷新后的落位）
    pane.handleGetData.mockImplementation(() => {
      pane.tableRef.value.dataList = DONE;
    });
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(INTERVAL);
    expect(pane.handleGetData).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("作用域销毁时停止轮询", async () => {
    const pane = await mountCenter();
    await pane.setRows([RUNNING]);
    expect(vi.getTimerCount()).toBe(1);

    pane.wrapper.unmount();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });

  it("页面未交付列表实例时不轮询也不报错", async () => {
    const pane = await mountCenter({ withTable: false });
    await vi.advanceTimersByTimeAsync(INTERVAL * 2);

    expect(vi.getTimerCount()).toBe(0);
    expect(pane.handleGetData).not.toHaveBeenCalled();
  });
});
