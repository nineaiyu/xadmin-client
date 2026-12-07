import { defineStore } from "pinia";
import { isSuccess } from "@/api/types";
import type { PushMessagePayload } from "@/utils/websocket/protocol";
import { PureWebSocket } from "@/utils/websocket";
import { openNoticeDetailDialog } from "@/components/ReNoticeShow/noticeDetailDialog";
import { dispatchPushMessage } from "./noticePush";

import { store } from "../utils";

/**
 * 站内消息通知 store：消息推送 WebSocket 连接 + 未读计数 + 桌面/应用内通知分发。
 *
 * 从 user store 拆出（登录态与推送通道解耦）：user store 只保留身份信息，
 * 本 store 自持连接生命周期；登出经 messageHandler(onLogout) 注入的回调回连
 * user store，避免 store 间顶层循环依赖。推送帧的分派口径见 noticePush。
 */
export const useNoticeStore = defineStore("pure-notice", {
  state: () => ({
    /** 未读消息数量 */
    noticeCount: 0,
    /** 消息通知websocket */
    websocket: null as PureWebSocket | null
  }),
  actions: {
    SET_NOTICECOUNT(value: number) {
      this.noticeCount = Number(value);
    },
    INCR_NOTICECOUNT(value: number = 1) {
      this.noticeCount = (this.noticeCount ?? 0) + Number(value);
    },
    /** 关闭当前推送连接（主题切换重连 / 登出时调用） */
    disconnect() {
      this.websocket?.close();
      this.websocket = null;
    },
    /**
     * 站内信点击：就地弹出通知详情弹窗（与顶栏铃铛未读点击同形态，不跳转页面），
     * 并标记该条已读、同步未读角标。
     */
    async openNoticeDetail(data: PushMessagePayload) {
      openNoticeDetailDialog({ ...data });
      const pk = data?.pk;
      if (pk == null) return;
      // 打开即读（与铃铛一致）；业务码失败静默，角标由后续刷新纠正。
      // api 层动态引入：本 store 顶层静态引用走 http 链路的 api 模块会形成模块环
      // （api/base → utils/http → store/user → store/notice → api/user/notice）
      const { userNoticeReadApi } = await import("@/api/user/notice");
      userNoticeReadApi
        .batchRead({ pks: [pk] })
        .then(res => {
          if (isSuccess(res)) {
            this.SET_NOTICECOUNT(
              Math.max(0, Number(this.noticeCount ?? 0) - 1)
            );
          }
        })
        .catch(() => undefined);
    },
    /**
     * 建立消息推送通道并分派通知。
     *
     * :param identity: WS 连接标识（登录名，登录态归 user store，经参数注入）
     * :param onLogout: 服务端下发 logout 指令时执行（注入 user store 的登出，
     *                  避免本 store 反向依赖登录态模块）
     */
    messageHandler(identity: string, onLogout: () => void) {
      const onMessage = (raw: unknown) =>
        dispatchPushMessage(raw, {
          onLogout,
          openDetail: data => this.openNoticeDetail(data),
          incrUnread: () => this.INCR_NOTICECOUNT()
        });
      // 先关闭旧连接：重复调用 messageHandler（如重新拉取用户信息）时，
      // 避免叠加多个 WS 实例与其监听造成连接/内存泄漏
      this.websocket?.close();
      const socket = new PureWebSocket(identity, "xadmin", {
        openCallback: () => {
          socket.onMessage(data => {
            // onMessage 内含 await（markdown 分包加载）：拒绝必须有接住的地方
            void onMessage(data).catch(error => {
              console.warn("[notice] push message handling failed:", error);
            });
          });
        }
      });
      this.websocket = socket;
    }
  }
});

export function useNoticeStoreHook() {
  return useNoticeStore(store);
}
