import { vi } from "vitest";

/**
 * notice store 推送分派测试的环境替身。
 *
 * 推送连接用替身（真实实现的连接建立是异步的，替身构造后手动 open / 投递帧），另替换
 * 路由、应用内通知、桌面通知、详情弹窗与已读接口；剥标签（stripHtml）与 HTML 净化
 * （sanitizeHtml）走真实实现。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于被测模块登记。
 */

/** 假连接：构造与关闭写入 log，用于断言「先关旧连接再建新连接」的先后次序 */
const socketHub = vi.hoisted(() => {
  class FakeSocket {
    static created: Array<{ identity: string; group: string }> = [];
    static log: string[] = [];
    private handler: ((frame: unknown) => void) | null = null;
    onMessage = vi.fn((callback: (frame: unknown) => void) => {
      this.handler = callback;
    });
    close = vi.fn(() => {
      FakeSocket.log.push("close");
    });
    constructor(
      identity: string,
      group: string,
      private options?: { openCallback?: () => void }
    ) {
      FakeSocket.created.push({ identity, group });
      FakeSocket.log.push("create");
      socketHub.instance = this;
    }
    open() {
      this.options?.openCallback?.();
    }
    deliver(frame: unknown) {
      this.handler?.(frame);
    }
  }
  return { FakeSocket, instance: null as FakeSocket | null };
});

const mocks = vi.hoisted(() => ({
  openNoticeDetailDialog: vi.fn(),
  push: vi.fn(),
  currentRoute: { value: { meta: {} as { kiosk?: boolean } } },
  notify: vi.fn(),
  desktopNotify: vi.fn(),
  batchRead: vi.fn()
}));

vi.mock("@/utils/websocket", () => ({
  PureWebSocket: socketHub.FakeSocket
}));
vi.mock("@/router/router", () => ({
  router: { push: mocks.push, currentRoute: mocks.currentRoute }
}));
vi.mock("element-plus/es/components/notification/index.mjs", () => ({
  ElNotification: (...args: unknown[]) => mocks.notify(...args)
}));
vi.mock("@/api/user/notice", () => ({
  userNoticeReadApi: { batchRead: mocks.batchRead }
}));
vi.mock("@/utils/desktopNotify", async () => {
  const actual = await vi.importActual<typeof import("@/utils/desktopNotify")>(
    "@/utils/desktopNotify"
  );
  return { ...actual, notifyDesktop: mocks.desktopNotify };
});
vi.mock("@/components/ReNoticeShow/noticeDetailDialog", () => ({
  openNoticeDetailDialog: mocks.openNoticeDetailDialog
}));

/** 环境替身（hoisted 变量不能直接导出，经函数交出） */
export const noticePushMocks = () => mocks;

/** 假连接登记表（最近实例 / 构造与关闭次序） */
export const noticePushSocketHub = () => socketHub;

/** 复位替身：已读接口默认成功、路由回到非展板态、连接登记清空 */
export function resetNoticePushMocks() {
  vi.clearAllMocks();
  mocks.batchRead.mockResolvedValue({ code: 1000, data: null });
  mocks.currentRoute.value = { meta: {} };
  socketHub.FakeSocket.created.length = 0;
  socketHub.FakeSocket.log.length = 0;
}
