import { flushPromises, shallowMount } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getState: vi.fn(),
  sendCommand: vi.fn(),
  message: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/extensions/dataset/api/dataset/analysis", () => ({
  getScreenCommandState: mocks.getState,
  sendScreenCommand: mocks.sendCommand
}));

import ScreenControlForm from "../ScreenControlForm.vue";

const POLL_INTERVAL = 5000;

const mountPanel = () =>
  shallowMount(ScreenControlForm, {
    props: {
      row: { pk: "s1" } as never,
      dashboards: [
        { pk: "d1", name: "总览" },
        { pk: "d2", name: "明细" }
      ]
    }
  });

const tickPoll = async () => {
  await vi.advanceTimersByTimeAsync(POLL_INTERVAL);
  await flushPromises();
};

describe("ScreenControlForm 控制态轮询失败提示", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.getState.mockReset();
    mocks.message.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("打开时读取失败给一次提示", async () => {
    mocks.getState.mockRejectedValue(new Error("network down"));
    const wrapper = mountPanel();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledTimes(1);
    expect(mocks.message).toHaveBeenCalledWith("network down", {
      type: "warning"
    });
    wrapper.unmount();
  });

  it("轮询连续失败只提示一次，不每拍刷屏", async () => {
    mocks.getState.mockRejectedValue(new Error("network down"));
    const wrapper = mountPanel();
    await flushPromises();
    expect(mocks.message).toHaveBeenCalledTimes(1);

    await tickPoll();
    await tickPoll();
    await tickPoll();

    expect(mocks.message).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it("轮询恢复成功后再失败，重新给一次提示", async () => {
    mocks.getState.mockRejectedValueOnce(new Error("network down"));
    const wrapper = mountPanel();
    await flushPromises();
    expect(mocks.message).toHaveBeenCalledTimes(1);

    mocks.getState.mockResolvedValue({
      code: 1000,
      data: {
        state: { mode: "manual", index: 1, refresh_rev: 1, rev: 1, ts: "" }
      }
    });
    await tickPoll();

    mocks.getState.mockRejectedValue(new Error("network down"));
    await tickPoll();

    expect(mocks.message).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });
});
