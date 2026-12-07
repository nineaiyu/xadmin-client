// 必须位于首行：先登记环境替身，再加载夹具
import "./noticePushMocks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { sanitizeHtml } from "@/utils/sanitize";
import { useNoticeStore } from "../notice";
import {
  chatData,
  deliver,
  expectItalicText,
  lastDesktop,
  lastNotification,
  notifyMessageData,
  pushFrame
} from "./noticePushHarness";
import {
  noticePushMocks,
  noticePushSocketHub,
  resetNoticePushMocks
} from "./noticePushMocks";

const mocks = noticePushMocks();

describe("notice store 推送分派：站内信通知形态", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it.each([
    ["primary", ""],
    ["danger", "warning"],
    ["success", "success"],
    ["info", "info"]
  ])("等级 %s 映射为通知类型 %j", (level, expected) => {
    deliver(pushFrame(notifyMessageData({ level: { value: level } })));

    expect(lastNotification().type).toBe(expected);
  });

  it("标题为「类型-标题」；缺等级时不带类型；停留 5 秒", () => {
    const data = notifyMessageData({ level: undefined });
    deliver(pushFrame(data));

    const options = lastNotification();
    expect(options.title).toBe("通知-审批提醒");
    expect(options.type).toBeUndefined();
    expect(options.duration).toBe(5000);
  });

  it("纯文本正文：包主题色 <i> 节点后仍走 HTML 通道", () => {
    deliver(pushFrame(notifyMessageData({ message: "今晚 22:00 例行维护" })));

    const options = lastNotification();
    expect(options.dangerouslyUseHTMLString).toBe(true);
    expectItalicText(options.message, "今晚 22:00 例行维护");
  });

  it("含比较号的纯文本不会被误判为 HTML", () => {
    deliver(pushFrame(notifyMessageData({ message: "5 < 6 且 3 > 2" })));

    expectItalicText(lastNotification().message, "5 < 6 且 3 > 2");
  });

  it.each([
    "<p>你有一条待审批</p>",
    "第一行<br>第二行",
    '<strong>已升级</strong><a href="/x">查看详情</a>'
  ])("HTML 正文 %s 保留排版标签，经净化后按字符串走 HTML 通道", message => {
    deliver(pushFrame(notifyMessageData({ message })));

    const options = lastNotification();
    expect(options.dangerouslyUseHTMLString).toBe(true);
    expect(options.message).toBe(sanitizeHtml(message));
  });

  it("桌面通知正文是剥标签后的纯文本", () => {
    deliver(
      pushFrame(notifyMessageData({ message: "<p>你有一条&nbsp;待审批</p>" }))
    );

    expect(lastDesktop().body).toBe("你有一条 待审批");
  });

  it("展板态下的 Markdown 站内信同样静默，未读照常累加", async () => {
    mocks.currentRoute.value = { meta: { kiosk: true } };
    const store = deliver(
      pushFrame(
        notifyMessageData({
          message: "## 维护窗口",
          message_format: { value: "markdown" }
        })
      )
    );
    // Markdown 渲染器按需动态加载，等待首个 await 完成
    await vi.waitFor(() => expect(store.noticeCount).toBe(1));

    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.desktopNotify).not.toHaveBeenCalled();
  });

  it("应用内通知先于未读计数累加", () => {
    const countsAtNotify: number[] = [];
    mocks.notify.mockImplementation(() => {
      countsAtNotify.push(useNoticeStore().noticeCount);
    });

    const store = deliver(pushFrame(notifyMessageData()));

    expect(countsAtNotify).toEqual([0]);
    expect(store.noticeCount).toBe(1);
  });
});

describe("notice store 推送分派：聊天类", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it.each([
    ["chat_message", 3000],
    ["chat_private", 5000],
    ["chat_group", 5000]
  ] as const)("%s：点击跳聊天室并定位会话，停留 %i 毫秒", (type, duration) => {
    const data = chatData(type);
    const store = deliver(pushFrame(data));

    const options = lastNotification();
    expect(options.title).toBe("聊天室-@提醒");
    expect(options.duration).toBe(duration);
    expect(options.dangerouslyUseHTMLString).toBeUndefined();
    expectItalicText(options.message, "hello");

    options.onClick?.();
    expect(mocks.push).toHaveBeenCalledWith({
      name: "Chat",
      query: { room: "3" }
    });
    // 聊天类不入未读、不标记站内信已读
    expect(store.noticeCount).toBe(0);
    expect(mocks.openNoticeDetailDialog).not.toHaveBeenCalled();
    expect(mocks.batchRead).not.toHaveBeenCalled();
  });

  it("未带 room_id：跳聊天室不带定位参数", () => {
    const data: Record<string, unknown> = chatData("chat_message");
    delete data.room_id;
    deliver(pushFrame(data));

    lastNotification().onClick?.();

    expect(mocks.push).toHaveBeenCalledWith({ name: "Chat", query: {} });
  });

  it("桌面通知按聊天类（前台也弹），点击同样直达会话", () => {
    deliver(pushFrame(chatData("chat_private")));

    const payload = lastDesktop();
    expect(payload.type).toBe("chat");
    expect(payload.title).toBe("聊天室-@提醒");
    expect(payload.body).toBe("hello");
    expect(payload.tag).toBe("12");
    payload.onClick?.();
    expect(mocks.push).toHaveBeenCalledWith({
      name: "Chat",
      query: { room: "3" }
    });
  });
});

describe("notice store 推送分派：桌面通知", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it("站内信按普通推送；正文取纯文本预览；点击就地弹详情并标记已读", async () => {
    const data = notifyMessageData();
    const store = deliver(pushFrame(data));

    const payload = lastDesktop();
    expect(payload.type).toBe("push");
    expect(payload.title).toBe("通知-审批提醒");
    expect(payload.body).toBe("你有一条待审批");
    expect(payload.tag).toBe("7");

    payload.onClick?.();
    expect(mocks.openNoticeDetailDialog.mock.calls[0][0]).toMatchObject({
      pk: 7,
      title: "审批提醒"
    });
    await vi.waitFor(() => expect(store.noticeCount).toBe(0));
  });

  it("先发起桌面通知、再弹应用内通知；无 pk 的推送不带 tag", () => {
    const data = notifyMessageData({ pk: undefined });
    deliver(pushFrame(data));

    expect(lastDesktop().tag).toBeUndefined();
    expect(lastDesktop().onClick).toBeTypeOf("function");
    expect(mocks.desktopNotify.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.notify.mock.invocationCallOrder[0]
    );
  });

  it("展板态不发起桌面通知（站内信与聊天类一致）", () => {
    mocks.currentRoute.value = { meta: { kiosk: true } };
    deliver(pushFrame(notifyMessageData()));
    deliver(pushFrame(chatData("chat_group")));
    expect(mocks.desktopNotify).not.toHaveBeenCalled();
  });
});

describe("notice store 推送分派：会话指令与异常帧", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetNoticePushMocks();
  });

  it("logout：执行注入的登出，不弹应用内通知、未读不变", () => {
    const onLogout = vi.fn();

    const store = deliver(pushFrame({ message_type: "logout" }), onLogout);

    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(mocks.notify).not.toHaveBeenCalled();
    expect(store.noticeCount).toBe(0);
  });

  it("error：原始帧落控制台 warn，不进通知浮层、未读不变", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const frame = pushFrame({ message_type: "error", detail: "订阅已失效" });
    try {
      const store = deliver(frame);

      expect(warn).toHaveBeenCalledWith(
        "[notice] WebSocket error message:",
        frame
      );
      expect(mocks.notify).not.toHaveBeenCalled();
      expect(store.noticeCount).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });

  it("未知 message_type / 缺 data：不弹应用内通知、未读不变", () => {
    const store = useNoticeStore();
    store.messageHandler("xadmin", () => undefined);
    const socket = noticePushSocketHub().instance!;
    socket.open();
    for (const data of [
      { message_type: "future_kind", title: "x", message: "y" },
      undefined
    ]) {
      socket.deliver(pushFrame(data));
    }

    expect(mocks.notify).not.toHaveBeenCalled();
    expect(store.noticeCount).toBe(0);
    // 现状：桌面通知在按类型分派之前就已发起（是否真正弹出由桌面通知
    // 自身的开关与页面可见性决定），未知类型同样会走到这一步
    expect(mocks.desktopNotify).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["其它 action", { action: "userinfo", data: notifyMessageData() }],
    ["空对象", {}],
    ["字符串", "push_message"],
    ["数字", 42],
    ["null", null]
  ])("非 push_message 帧（%s）一律忽略", (_label, frame) => {
    const store = deliver(frame);

    expect(mocks.notify).not.toHaveBeenCalled();
    expect(mocks.desktopNotify).not.toHaveBeenCalled();
    expect(store.noticeCount).toBe(0);
  });
});
