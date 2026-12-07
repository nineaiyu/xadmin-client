import { describe, expect, it, vi } from "vitest";
import type { Ref, VNode } from "vue";

import type { ActionFormInstance } from "../instanceFormDialog";

/**
 * 节点动作 hook 特征测试：钉住返回面键顺序、四类动作的弹窗配置
 * （标题词条 / 成功文案 / 达标线提示）与请求载荷字段映射。
 */

const state = vi.hoisted(() => ({
  openMock: vi.fn(),
  addSign: vi.fn(),
  removeSign: vi.fn(),
  returnTo: vi.fn(),
  transfer: vi.fn()
}));

vi.mock("../instanceNodeActionDialog", () => ({
  openNodeActionDialog: state.openMock
}));
vi.mock("@/api/approval/approvalFlow", () => ({
  approvalInstanceApi: {
    addSign: (...args: unknown[]) => state.addSign(...args),
    removeSign: (...args: unknown[]) => state.removeSign(...args),
    returnTo: (...args: unknown[]) => state.returnTo(...args),
    transfer: (...args: unknown[]) => state.transfer(...args)
  }
}));
vi.mock("../../components/AddSignForm.vue", () => ({
  default: { name: "AddSignForm" }
}));
vi.mock("../../components/RemoveSignForm.vue", () => ({
  default: { name: "RemoveSignForm" }
}));
vi.mock("../../components/ReturnForm.vue", () => ({
  default: { name: "ReturnForm" }
}));
vi.mock("../../components/TransferForm.vue", () => ({
  default: { name: "TransferForm" }
}));

import type { TFunction } from "../instanceFormShared";
import { useInstanceNodeActions } from "../useInstanceNodeActions";

type Row = { pk?: string | number; title?: string };
type DialogOptions = {
  t: TFunction;
  refresh: () => void;
  row: Row;
  titleKey: string;
  formRef: Ref<ActionFormInstance<Record<string, unknown>> | undefined>;
  render: () => VNode;
  apiReq: (payload: Record<string, unknown>) => Promise<unknown>;
  successKey?: string;
  notifyProgress?: boolean;
};

const t = ((key: string) => key) as TFunction;

function setup(refresh = vi.fn()) {
  return useInstanceNodeActions({ t, refresh });
}

function lastOptions(): DialogOptions {
  return state.openMock.mock.calls.at(-1)?.[0] as DialogOptions;
}

describe("useInstanceNodeActions 返回面", () => {
  it("键集与顺序固定", () => {
    expect(Object.keys(setup())).toEqual([
      "openAddSign",
      "openTransfer",
      "openRemoveSign",
      "openReturn"
    ]);
  });
});

describe("加签", () => {
  it("弹窗配置 + usernames/comment 载荷映射", async () => {
    const refresh = vi.fn();
    const actions = setup(refresh);
    state.openMock.mockClear();

    actions.openAddSign({ pk: "7", title: "报销单" });
    const options = lastOptions();
    expect(options.titleKey).toBe("systemApprovalInstance.addSignTitle");
    expect(options.t).toBe(t);
    expect(options.refresh).toBe(refresh);
    expect(options.row).toEqual({ pk: "7", title: "报销单" });
    expect(options.notifyProgress).toBe(true);
    expect(options.successKey).toBeUndefined();

    const vnode = options.render();
    expect((vnode.type as { name?: string }).name).toBe("AddSignForm");
    expect((vnode.ref as { r?: unknown }).r).toBe(options.formRef);

    state.addSign.mockResolvedValue({ code: 1000 });
    await options.apiReq({ usernames: "u1,u2", comment: "同意" });
    expect(state.addSign).toHaveBeenCalledWith("7", "u1,u2", "同意");
  });

  it("缺 pk 时请求主键回落空串", async () => {
    const actions = setup();
    state.openMock.mockClear();
    actions.openAddSign({});
    state.addSign.mockResolvedValue({ code: 1000 });
    await lastOptions().apiReq({ usernames: "u1", comment: "" });
    expect(state.addSign).toHaveBeenCalledWith("", "u1", "");
  });
});

describe("减签", () => {
  it("弹窗配置 + task/comment 载荷映射，表单收到行主键", async () => {
    const actions = setup();
    state.openMock.mockClear();

    actions.openRemoveSign({ pk: "8" });
    const options = lastOptions();
    expect(options.titleKey).toBe("systemApprovalInstance.removeSignTitle");
    expect(options.notifyProgress).toBe(true);

    const vnode = options.render();
    expect((vnode.type as { name?: string }).name).toBe("RemoveSignForm");
    expect(vnode.props?.pk).toBe("8");
    expect((vnode.ref as { r?: unknown }).r).toBe(options.formRef);

    state.removeSign.mockResolvedValue({ code: 1000 });
    await options.apiReq({ task: "t1", comment: "撤回" });
    expect(state.removeSign).toHaveBeenCalledWith("8", "t1", "撤回");
  });
});

describe("退回", () => {
  it("弹窗配置 + reason/target_order 载荷映射，带固定成功文案", async () => {
    const actions = setup();
    state.openMock.mockClear();

    actions.openReturn({ pk: "9", title: "请假" });
    const options = lastOptions();
    expect(options.titleKey).toBe("systemApprovalInstance.returnTitle");
    expect(options.successKey).toBe("systemApprovalInstance.returnOk");
    expect(options.notifyProgress).toBeUndefined();

    const vnode = options.render();
    expect((vnode.type as { name?: string }).name).toBe("ReturnForm");
    expect(vnode.props?.pk).toBe("9");
    expect((vnode.ref as { r?: unknown }).r).toBe(options.formRef);

    state.returnTo.mockResolvedValue({ code: 1000 });
    await options.apiReq({ reason: "材料不全", target_order: 2 });
    expect(state.returnTo).toHaveBeenCalledWith("9", "材料不全", 2);

    await options.apiReq({ reason: "重新审" });
    expect(state.returnTo).toHaveBeenLastCalledWith("9", "重新审", undefined);
  });
});

describe("转交", () => {
  it("弹窗配置 + username/comment 载荷映射，带固定成功文案", async () => {
    const actions = setup();
    state.openMock.mockClear();

    actions.openTransfer({ pk: 10 });
    const options = lastOptions();
    expect(options.titleKey).toBe("systemApprovalInstance.transferTitle");
    expect(options.successKey).toBe("systemApprovalInstance.transferOk");
    expect(options.notifyProgress).toBeUndefined();

    const vnode = options.render();
    expect((vnode.type as { name?: string }).name).toBe("TransferForm");
    expect((vnode.ref as { r?: unknown }).r).toBe(options.formRef);

    state.transfer.mockResolvedValue({ code: 1000 });
    await options.apiReq({ username: "bob", comment: "代处理" });
    // 数字主键原样下传（row.pk ?? "" 不强制字符串化，按现状钉住）
    expect(state.transfer).toHaveBeenCalledWith(10, "bob", "代处理");
  });
});
