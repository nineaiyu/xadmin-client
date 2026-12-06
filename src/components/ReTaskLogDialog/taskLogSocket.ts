import { WS } from "@/utils/websocket";
import type { SocketLike, TaskLogStatus } from "./taskLogShared";

export type CloseHandler = (code?: number) => void;

/** 建连时的两个入口：消息到达与连接断开（带事件码） */
export type SocketHandlers = {
  onMessage: (payload: unknown) => void;
  onClose: CloseHandler;
};

/** 默认通道：WS 实例自身的 closeCallback 不带事件码，额外挂 close 监听取码 */
export function createDefaultSocket(
  url: string,
  handlers: SocketHandlers
): SocketLike {
  // 不传 closeCallback：WS 类的 closeCallback 不带事件码，且会先于 close 监听触发，
  // 会让 4401/4403 丢失。只在原生 close 事件里取码，两种断开都走同一入口。
  const socket = new WS(url, { autoReconnect: false });
  socket.onMessage(handlers.onMessage);
  socket.socket?.addEventListener("close", event => {
    handlers.onClose((event as CloseEvent).code);
  });
  return socket;
}

/**
 * 鉴权失败的终态：4401 未登录 / 4403 无权。
 * 这类断开不是「暂无输出」，直接给终态而不降级轮询；其余断开返回 null。
 */
export function deniedStatusOf(
  code?: number
): Extract<TaskLogStatus, "unauthorized" | "forbidden"> | null {
  if (code === 4401) return "unauthorized";
  if (code === 4403) return "forbidden";
  return null;
}
