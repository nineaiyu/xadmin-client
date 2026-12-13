import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
  invalidateMetaCache: vi.fn(),
  confirm: vi.fn(),
  isSuccess: vi.fn()
}));

vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/metaCache", () => ({
  invalidateMetaCache: mocks.invalidateMetaCache
}));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => mocks.confirm }));
vi.mock("@/api/types", () => ({ isSuccess: mocks.isSuccess }));
// 弹层与导入导出不属本 spec 关注面：桩掉以免连带加载整条依赖链
vi.mock("../handle-dialog", () => ({ openDialogDrawer: vi.fn() }));
vi.mock("../handle-record", () => ({
  handleExportData: vi.fn(),
  handleImportData: vi.fn()
}));

import { onSwitchChange } from "../handle";

/** 行内开关的确认弹窗与请求链路都是 Promise 链：等微任务全部排空 */
const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function triggerSwitch(
  failed: () => void,
  row: { pk: number; enabled: boolean }
) {
  onSwitchChange({
    t: (key: string) => key,
    updateApi: () => Promise.resolve({ code: 1001, detail: "不允许变更" }),
    switchLoadMap: ref({}),
    index: 0,
    row,
    field: "enabled",
    actionMsg: "启用",
    failed
  });
}

describe("onSwitchChange 开关回滚", () => {
  beforeEach(() => {
    mocks.message.mockClear();
    mocks.confirm.mockReset();
    mocks.isSuccess.mockReset();
  });

  it("业务码失败时回滚开关新值，并继续调用调用方 failed", async () => {
    mocks.confirm.mockResolvedValue(true);
    mocks.isSuccess.mockReturnValue(false);
    const failed = vi.fn();
    // el-switch 的 v-model 已把行值翻成 true，接口再失败
    const row = { pk: 1, enabled: true };

    triggerSwitch(failed, row);
    await flush();

    expect(row.enabled).toBe(false);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it("成功时保留开关新值且不调用 failed", async () => {
    mocks.confirm.mockResolvedValue(true);
    mocks.isSuccess.mockReturnValue(true);
    const failed = vi.fn();
    const row = { pk: 2, enabled: true };

    triggerSwitch(failed, row);
    await flush();

    expect(row.enabled).toBe(true);
    expect(failed).not.toHaveBeenCalled();
  });
});
