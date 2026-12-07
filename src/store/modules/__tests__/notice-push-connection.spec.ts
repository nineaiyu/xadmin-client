// 必须位于首行：先登记环境替身，再加载夹具
import "./noticePushMocks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { toRaw } from "vue";
import { useNoticeStore } from "../notice";
import { deliver, notifyMessageData, pushFrame } from "./noticePushHarness";
import {
  noticePushMocks,
  noticePushSocketHub,
  resetNoticePushMocks
} from "./noticePushMocks";

const mocks = noticePushMocks();

describe("notice store 推送连接生命周期", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it("以登录名建连；重复调用先关旧连接再建新连接", () => {
    const store = useNoticeStore();
    store.messageHandler("alice", () => undefined);
    const first = noticePushSocketHub().instance!;

    store.messageHandler("bob", () => undefined);

    expect(first.close).toHaveBeenCalledTimes(1);
    expect(noticePushSocketHub().FakeSocket.created).toEqual([
      { identity: "alice", group: "xadmin" },
      { identity: "bob", group: "xadmin" }
    ]);
    expect(noticePushSocketHub().FakeSocket.log).toEqual([
      "create",
      "close",
      "create"
    ]);
    expect(toRaw(store.websocket)).toBe(noticePushSocketHub().instance);
    expect(noticePushSocketHub().instance).not.toBe(first);
  });

  it("disconnect：关闭当前连接并清空持有；未建连接时无事发生", () => {
    const store = useNoticeStore();
    store.disconnect();

    store.messageHandler("xadmin", () => undefined);
    store.disconnect();
    expect(noticePushSocketHub().instance!.close).toHaveBeenCalledTimes(1);
    expect(store.websocket).toBeNull();
  });

  it("处理链路抛错被接住并落 warn，连接与监听不受影响", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      mocks.notify.mockImplementationOnce(() => {
        throw new Error("boom");
      });
      const store = deliver(pushFrame(notifyMessageData()));
      await vi.waitFor(() =>
        expect(warn).toHaveBeenCalledWith(
          "[notice] push message handling failed:",
          expect.objectContaining({ message: "boom" })
        )
      );
      expect(store.websocket).not.toBeNull();

      // 同一条连接上的下一帧照常处理
      noticePushSocketHub().instance!.deliver(pushFrame(notifyMessageData()));
      expect(mocks.notify).toHaveBeenCalledTimes(2);
      expect(store.noticeCount).toBe(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("notice store 站内信详情", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it("缺 pk：只弹详情，不标记已读", async () => {
    const store = useNoticeStore();

    await store.openNoticeDetail({ title: "无主键的推送" });

    expect(mocks.openNoticeDetailDialog).toHaveBeenCalledWith({
      title: "无主键的推送"
    });
    expect(mocks.batchRead).not.toHaveBeenCalled();
  });

  it("角标最多减到 0", async () => {
    const store = useNoticeStore();

    await store.openNoticeDetail({ pk: 7 });
    await vi.waitFor(() => expect(store.noticeCount).toBe(0));
    expect(mocks.batchRead).toHaveBeenCalledWith({ pks: [7] });
  });

  it.each([
    ["业务码失败", () => mocks.batchRead.mockResolvedValueOnce({ code: 1001 })],
    [
      "请求异常",
      () => mocks.batchRead.mockRejectedValueOnce(new Error("network"))
    ]
  ])("标记已读%s：角标不减，也不产生未处理拒绝", async (_label, arrange) => {
    const store = useNoticeStore();
    store.SET_NOTICECOUNT(3);
    arrange();

    await store.openNoticeDetail({ pk: 7 });
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(mocks.batchRead).toHaveBeenCalledWith({ pks: [7] });
    expect(store.noticeCount).toBe(3);
  });
});
