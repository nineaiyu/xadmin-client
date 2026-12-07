import { vi } from "vitest";

/**
 * useRecordCenter 挂载测试的环境替身。
 *
 * 只替换 hook 之外的依赖：权限判定（依赖登录态与路由元信息）、任务中心重跑接口、
 * 任务日志弹窗、全局消息与图标解析。字典 tag 映射（statusTagProps）、i18n、文件大小
 * 格式化与错误归一化走真实实现。
 *
 * 使用方 spec 必须把本模块放在第一条 import，确保替身先于被测模块登记。
 */

const mocks = vi.hoisted(() => ({
  hasAuth: vi.fn<() => boolean>(),
  usePageAuth: vi.fn(),
  rerun: vi.fn(),
  openTaskLogDialog: vi.fn(),
  message: vi.fn()
}));

vi.mock("@/router/utils", () => ({
  hasAuth: mocks.hasAuth,
  usePageAuth: mocks.usePageAuth
}));
vi.mock("@/api/task/task", () => ({
  taskCenterApi: { rerun: mocks.rerun }
}));
vi.mock("@/components/ReTaskLogDialog/taskLogDialog", () => ({
  openTaskLogDialog: mocks.openTaskLogDialog
}));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/components/ReIcon/src/hooks", () => ({
  useRenderIcon: (icon: unknown) => icon
}));

/** 环境替身（hoisted 变量不能直接导出，经函数交出） */
export const recordCenterMocks = () => mocks;

/** 三项权限的开合 */
export interface AuthFlags {
  canRerun?: boolean;
  download?: boolean;
  log?: boolean;
}

/** 复位替身并给权限缺省值（默认全开）；重跑接口默认成功（业务成功码 1000） */
export function resetRecordCenterMocks(auth: AuthFlags = {}) {
  mocks.hasAuth.mockReset().mockReturnValue(auth.canRerun ?? true);
  mocks.usePageAuth.mockReset().mockReturnValue({
    download: auth.download ?? true,
    log: auth.log ?? true
  });
  mocks.rerun
    .mockReset()
    .mockResolvedValue({ code: 1000, detail: "ok", data: null });
  mocks.openTaskLogDialog.mockReset();
  mocks.message.mockReset();
}
