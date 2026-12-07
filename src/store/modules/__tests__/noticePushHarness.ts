import { isVNode, type VNode } from "vue";
import { expect } from "vitest";

import { useNoticeStore } from "../notice";
import { noticePushMocks, noticePushSocketHub } from "./noticePushMocks";

export type InAppNotification = {
  title?: string;
  message?: unknown;
  duration?: number;
  dangerouslyUseHTMLString?: boolean;
  type?: string;
  onClick?: () => void;
};

export type DesktopPayload = {
  type: string;
  title: string;
  body: string;
  tag?: string;
  onClick?: () => void;
};

/** 组装一条出站 push_message 帧（isOutboundMessage 仅校验 action） */
export function pushFrame(data: Record<string, unknown> | undefined) {
  return {
    action: "push_message",
    code: 1000,
    detail: "",
    timestamp: "2026-10-14T00:00:00Z",
    v: 1,
    data
  };
}

/** 以登录名 xadmin 建连并投递一帧；返回 store 供断言 */
export function deliver(frame: unknown, onLogout = () => undefined) {
  const store = useNoticeStore();
  store.messageHandler("xadmin", onLogout);
  noticePushSocketHub().instance!.open();
  noticePushSocketHub().instance!.deliver(frame);
  return store;
}

export const notifyMessageData = (overrides: Record<string, unknown> = {}) => ({
  message_type: "notify_message",
  pk: 7,
  title: "审批提醒",
  message: "<p>你有一条待审批</p>",
  level: { value: "primary" },
  notice_type: { value: 1, label: "通知" },
  ...overrides
});

export const chatData = (
  messageType: "chat_message" | "chat_private" | "chat_group"
) => ({
  message_type: messageType,
  pk: 12,
  room_id: 3,
  title: "@提醒",
  message: "hello",
  notice_type: { value: 0, label: "聊天室" }
});

/** 取最近一次应用内通知的参数 */
export function lastNotification(): InAppNotification {
  const options = noticePushMocks().notify.mock.calls.at(-1)?.[0] as
    InAppNotification | undefined;
  if (!options) throw new Error("未发出应用内通知");
  return options;
}

/** 取最近一次桌面通知的载荷 */
export function lastDesktop(): DesktopPayload {
  const payload = noticePushMocks().desktopNotify.mock.calls.at(-1)?.[0] as
    DesktopPayload | undefined;
  if (!payload) throw new Error("未发起桌面通知");
  return payload;
}

/** 节点的文本子节点（兼容编译成插槽对象的子节点） */
function vnodeText(vnode: VNode): unknown {
  const children = vnode.children;
  if (
    typeof children === "object" &&
    children !== null &&
    !Array.isArray(children) &&
    "default" in children
  ) {
    return (children as { default: () => unknown[] }).default()[0];
  }
  return children;
}

/** 断言消息是带主题色的 <i> 节点且文本子节点一致 */
export function expectItalicText(message: unknown, text: string) {
  if (!isVNode(message)) throw new Error("通知正文不是 <i> 节点");
  expect(message.type).toBe("i");
  expect(message.props).toEqual({ style: "color: var(--el-color-primary)" });
  expect(vnodeText(message)).toBe(text);
}
