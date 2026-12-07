import { h, type VNode } from "vue";
import {
  MessageAction,
  isOutboundMessage,
  type PushMessagePayload
} from "@/utils/websocket/protocol";
import { notifyDesktop, stripHtml } from "@/utils/desktopNotify";
import { sanitizeHtml } from "@/utils/sanitize";
import { isKioskMeta } from "@/utils/kiosk";
import { resolveMessageFormat } from "@/utils/noticeFormat";
import { ElNotification } from "element-plus/es/components/notification/index.mjs";
import type { NotificationOptions, NotificationType } from "element-plus";

import { router } from "@/router/router";

/**
 * Markdown → 纯文本预览。
 *
 * 动态引入：markdown-it 约 40KB（gzip），本模块属首屏闭包（由 notice store 静态引用），
 * 静态引入会把整个渲染器带进首屏；只有真正收到 Markdown 公告推送时才加载（模块
 * Promise 缓存，后续推送不再重复加载）。
 */
let markdownPreviewModule: Promise<typeof import("@/utils/markdown")> | null =
  null;

async function markdownPreviewText(content: string): Promise<string> {
  markdownPreviewModule ??= import("@/utils/markdown");
  const { markdownToPlainText } = await markdownPreviewModule;
  return markdownToPlainText(content);
}

/** 推送处理需要由 notice store 落位的动作（经参数注入，本模块不反向依赖 store） */
export interface PushDeps {
  /** 服务端下发 logout 指令时执行 */
  onLogout: () => void;
  /** 站内信点击：就地弹出详情并标记已读 */
  openDetail: (data: PushMessagePayload) => void;
  /** 未读计数累加 */
  incrUnread: () => void;
}

/** 通知标题：`类型-标题` */
const pushTitle = (data: PushMessagePayload) =>
  `${data?.notice_type?.label}-${data?.title}`;

/** 聊天类推送（@提及 / 私聊 / 群聊）：桌面通知前台也弹，点击直达会话 */
function isChatPush(data: PushMessagePayload): boolean {
  return (
    data?.message_type === "chat_message" ||
    data?.message_type === "chat_private" ||
    data?.message_type === "chat_group"
  );
}

/** 聊天室跳转：服务端下发 room_id 时定位到该会话 */
function chatLocation(data: PushMessagePayload) {
  return {
    name: "Chat",
    query: data?.room_id ? { room: String(data.room_id) } : {}
  };
}

/** 纯文本正文包一层主题色 */
const italicText = (text: string | undefined): VNode =>
  h("i", { style: "color: var(--el-color-primary)" }, text);

/**
 * 通知等级 → 应用内通知类型：primary 无对应类型（空串＝默认色），danger 归并为 warning
 */
function notifyLevelType(
  data: PushMessagePayload
): NotificationType | undefined {
  return (data?.level?.value
    ?.replace("primary", "")
    ?.replace("danger", "warning") ?? undefined) as
    NotificationType | undefined;
}

/**
 * 站内信的应用内通知正文：Markdown 只走纯文本并禁用 HTML 通道；富文本先判是否含
 * HTML——纯文本包一层主题色，HTML 必须经 DOMPurify 净化（notice_type 不是安全边界，
 * 历史脏数据 / 新增类型同样可能带 HTML）
 */
function notifyMessageContent(
  data: PushMessagePayload,
  previewText: string,
  isMarkdown: boolean
): Pick<NotificationOptions, "message" | "dangerouslyUseHTMLString"> {
  if (isMarkdown) {
    // Markdown 公告：预览用纯文本，禁用 HTML 通道（渲染结果不塞进通知）
    return { message: previewText, dangerouslyUseHTMLString: false };
  }
  // 统一按字符串测试（RegExp.test 本身会 ToString；显式归一消除类型歧义）
  const raw = String(data?.message ?? "");
  const isHtml =
    /<(?=.*? .*?\/ ?>|br|hr|input|!--|wbr)[a-z]+.*?>|<([a-z]+).*?<\/\1>/i.test(
      raw
    );
  return {
    message: isHtml ? sanitizeHtml(raw) : italicText(data?.message),
    dangerouslyUseHTMLString: true
  };
}

/** 聊天类应用内通知：点击跳聊天室并定位到该会话（服务端下发 room_id） */
function chatNotification(
  data: PushMessagePayload,
  duration: number
): Partial<NotificationOptions> {
  return {
    title: pushTitle(data),
    message: italicText(data?.message),
    duration,
    onClick: () => router.push(chatLocation(data))
  };
}

/**
 * 桌面通知：聊天类前台也弹，其余站内推送仅页面不可见时弹（是否真正弹出由
 * notifyDesktop 判定）；点击行为与应用内通知一致
 */
function notifyPushDesktop(
  data: PushMessagePayload,
  previewText: string,
  chat: boolean,
  deps: PushDeps
) {
  notifyDesktop({
    type: chat ? "chat" : "push",
    title: pushTitle(data),
    body: previewText,
    tag: data?.pk ? String(data.pk) : undefined,
    onClick: () => {
      if (chat) router.push(chatLocation(data));
      else deps.openDetail(data);
    }
  });
}

/**
 * 分派一条入站帧（notice store 的连接回调）：只处理 push_message 通知推送，其余帧
 * 原样忽略。
 *
 * 展板态（大屏投屏等全屏展示页）不弹浮层：公告横幅会直接盖住画面。未读计数照常累加、
 * 登出指令照常执行（只屏蔽「弹窗」这一层）。
 */
export async function dispatchPushMessage(
  raw: unknown,
  deps: PushDeps
): Promise<void> {
  // 协议帧分派（protocol.ts）：仅处理 push_message 通知推送
  if (!isOutboundMessage<PushMessagePayload>(raw, MessageAction.PUSH_MESSAGE)) {
    return;
  }
  const data = raw.data ?? {};
  const quiet = isKioskMeta(router.currentRoute.value?.meta);
  // 推送预览只走纯文本：Markdown 先渲染再取文本（否则通知里出现 ** / #），
  // HTML 保持既有剥标签口径
  const isMarkdownMessage =
    resolveMessageFormat(data?.message_format) === "markdown";
  // 仅 Markdown 分支有 await：其余推送在帧回调内同步处理完
  const previewText = isMarkdownMessage
    ? await markdownPreviewText(String(data?.message ?? ""))
    : stripHtml(String(data?.message ?? ""));
  if (!quiet) notifyPushDesktop(data, previewText, isChatPush(data), deps);
  switch (data?.message_type) {
    case "notify_message": {
      if (!quiet) {
        ElNotification({
          title: pushTitle(data),
          duration: 5000,
          type: notifyLevelType(data),
          // 点击就地弹出通知详情弹窗（与顶栏铃铛一致），不再跳转「我的通知」页
          onClick: () => deps.openDetail(data),
          ...notifyMessageContent(data, previewText, isMarkdownMessage)
        });
      }
      deps.incrUnread();
      break;
    }
    case "chat_message":
      // @提及：点击跳聊天室并定位到该会话（服务端下发 room_id）
      if (!quiet) ElNotification(chatNotification(data, 3000));
      break;
    case "chat_private":
    case "chat_group":
      // 私聊/群聊提醒（未开聊天室时推送）：点击直达该会话
      if (!quiet) ElNotification(chatNotification(data, 5000));
      break;
    case "logout":
      deps.onLogout();
      break;
    case "error":
      // 服务端下发的错误事件：不入通知浮层（防刷屏），但必须以 warn
      // 落控制台——此前 console.log 级别的吞错在排查时形同没有日志
      console.warn("[notice] WebSocket error message:", raw);
      break;
  }
}
