import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SubmissionItem } from "@/extensions/dataset/api/dataset/dform";

/**
 * 我的填报行级动作特征测试：详情抽屉参数、删除/提交/重新提交/撤回的
 * 确认门与成功/业务失败/网络异常三分支，以及提示与刷新的先后次序。
 */

const mocks = vi.hoisted(() => ({
  addDrawer: vi.fn(),
  message: vi.fn(),
  destroy: vi.fn(),
  submit: vi.fn(),
  resubmit: vi.fn(),
  cancel: vi.fn()
}));

vi.mock("@/components/ReDrawer", () => ({ addDrawer: mocks.addDrawer }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/extensions/dataset/api/dataset/dform", () => ({
  submissionApi: {
    destroy: mocks.destroy,
    submit: mocks.submit,
    resubmit: mocks.resubmit
  }
}));
vi.mock("@/api/approval/approvalFlow", () => ({
  approvalInstanceApi: { cancel: mocks.cancel }
}));
vi.mock("@/extensions/dataset/form/components/SubmissionDetail.vue", () => ({
  default: { name: "SubmissionDetail" }
}));

import { drawerSize } from "@/components/ReDialog/size";
import SubmissionDetail from "@/extensions/dataset/form/components/SubmissionDetail.vue";
import { createSubmissionActions } from "../formMySubmissionActions";

type DialogOptions = {
  title: string;
  size: unknown;
  destroyOnClose: boolean;
  closeOnClickModal: boolean;
  hideFooter: boolean;
  props: { row: SubmissionItem };
  contentRenderer: () => { type: unknown };
};

const row = (overrides: Partial<SubmissionItem> = {}): SubmissionItem => ({
  pk: "abcdef1234567890",
  form: "f1",
  form_name: "表单A",
  data: {},
  instance: "inst-1",
  created_time: "2026-12-07T00:00:00Z",
  ...overrides
});

const t = vi.fn((key: string, params?: unknown) => {
  void params;
  return key;
});

function build() {
  const confirm = vi.fn();
  const refresh = vi.fn();
  const actions = createSubmissionActions({ t: t as never, refresh, confirm });
  return { actions, confirm, refresh };
}

beforeEach(() => {
  mocks.destroy.mockResolvedValue({ code: 1000, detail: "" });
  mocks.submit.mockResolvedValue({ code: 1000, detail: "" });
  mocks.resubmit.mockResolvedValue({ code: 1000, detail: "" });
  mocks.cancel.mockResolvedValue({ code: 1000, detail: "" });
});

describe("createSubmissionActions 返回面与详情抽屉", () => {
  it("返回面键集与顺序稳定（列按钮按名解构）", () => {
    const { actions } = build();
    expect(Object.keys(actions)).toEqual([
      "openDetail",
      "remove",
      "submitDraft",
      "resubmit",
      "cancel"
    ]);
  });

  it("openDetail：标题为主键前 8 位大写，只读抽屉参数稳定", () => {
    const { actions } = build();
    const target = row();

    actions.openDetail(target);

    expect(mocks.addDrawer).toHaveBeenCalledTimes(1);
    const options = mocks.addDrawer.mock.calls[0][0] as DialogOptions;
    expect(options.title).toBe("表单A - ABCDEF12");
    expect(options.size).toEqual(drawerSize("md"));
    expect(options.destroyOnClose).toBe(true);
    expect(options.closeOnClickModal).toBe(true);
    expect(options.hideFooter).toBe(true);
    expect(options.props).toEqual({ row: target });
    expect(options.contentRenderer().type).toBe(SubmissionDetail);
  });
});

describe("createSubmissionActions 删除", () => {
  it("确认取消：不发起删除、不刷新", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(false);

    await actions.remove(row());

    expect(confirm).toHaveBeenCalledWith("dform.removeConfirm", {
      danger: true,
      draggable: true
    });
    expect(t).toHaveBeenCalledWith("dform.removeConfirm", { name: "表单A" });
    expect(mocks.destroy).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("成功：删除后刷新，不提示", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);

    await actions.remove(row());

    expect(mocks.destroy).toHaveBeenCalledWith("abcdef1234567890");
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("业务失败：提示服务端 detail，不刷新", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);
    mocks.destroy.mockResolvedValue({ code: 1001, detail: "无权限" });

    await actions.remove(row());

    expect(mocks.message).toHaveBeenCalledWith("无权限", { type: "warning" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("业务失败且无 detail：回退通用失败文案", async () => {
    const { actions, confirm } = build();
    confirm.mockResolvedValue(true);
    mocks.destroy.mockResolvedValue({ code: 1001 });

    await actions.remove(row());

    expect(mocks.message).toHaveBeenCalledWith("results.failed", {
      type: "warning"
    });
  });

  it("网络异常：归一为可读失败结果，不产生 unhandled rejection", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);
    mocks.destroy.mockRejectedValue(new Error("断网"));

    await expect(actions.remove(row())).resolves.toBeUndefined();

    expect(mocks.message).toHaveBeenCalledWith("断网", { type: "warning" });
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("createSubmissionActions 提交/重新提交", () => {
  it("提交草稿成功：先成功提示再刷新，确认框为警告型", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);

    await actions.submitDraft(row());

    expect(confirm).toHaveBeenCalledWith("dform.submitConfirm", {
      type: "warning"
    });
    expect(mocks.submit).toHaveBeenCalledWith("abcdef1234567890");
    expect(mocks.message).toHaveBeenCalledWith("dform.submitDraftOk", {
      type: "success"
    });
    expect(mocks.message.mock.invocationCallOrder[0]).toBeLessThan(
      refresh.mock.invocationCallOrder[0]
    );
  });

  it("提交草稿确认取消：不发起提交", async () => {
    const { actions, confirm } = build();
    confirm.mockResolvedValue(false);

    await actions.submitDraft(row());

    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("提交草稿业务失败：提示 detail，不刷新", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);
    mocks.submit.mockResolvedValue({ code: 1001, detail: "校验失败" });

    await actions.submitDraft(row());

    expect(mocks.message).toHaveBeenCalledWith("校验失败", { type: "warning" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("重新提交成功：提示后刷新；确认取消则不发起", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);

    await actions.resubmit(row());

    expect(confirm).toHaveBeenCalledWith("dform.resubmitConfirm", {
      type: "warning"
    });
    expect(mocks.resubmit).toHaveBeenCalledWith("abcdef1234567890");
    expect(mocks.message).toHaveBeenCalledWith("dform.resubmitOk", {
      type: "success"
    });
    expect(refresh).toHaveBeenCalledTimes(1);

    mocks.message.mockClear();
    confirm.mockResolvedValue(false);
    await actions.resubmit(row());
    expect(mocks.resubmit).toHaveBeenCalledTimes(1);
    expect(mocks.message).not.toHaveBeenCalled();
  });

  it("重新提交网络异常：提示异常文案", async () => {
    const { actions, confirm } = build();
    confirm.mockResolvedValue(true);
    mocks.resubmit.mockRejectedValue(new Error("超时"));

    await actions.resubmit(row());

    expect(mocks.message).toHaveBeenCalledWith("超时", { type: "warning" });
  });
});

describe("createSubmissionActions 撤回", () => {
  it("无流程实例：直接提示且不进入确认/请求", async () => {
    const { actions, confirm } = build();

    await actions.cancel(row({ instance: null }));

    expect(mocks.message).toHaveBeenCalledWith("dform.withdrawNoInstance", {
      type: "warning"
    });
    expect(confirm).not.toHaveBeenCalled();
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it("确认取消：不发起撤回", async () => {
    const { actions, confirm } = build();
    confirm.mockResolvedValue(false);

    await actions.cancel(row());

    expect(confirm).toHaveBeenCalledWith("dform.withdrawConfirm", {
      type: "warning"
    });
    expect(mocks.cancel).not.toHaveBeenCalled();
  });

  it("撤回成功：按实例主键发起，提示后刷新", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);

    await actions.cancel(row());

    expect(mocks.cancel).toHaveBeenCalledWith("inst-1");
    expect(mocks.message).toHaveBeenCalledWith("dform.withdrawOk", {
      type: "success"
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("撤回业务失败：提示 detail，不刷新", async () => {
    const { actions, confirm, refresh } = build();
    confirm.mockResolvedValue(true);
    mocks.cancel.mockResolvedValue({ code: 1001, detail: "流程已结束" });

    await actions.cancel(row());

    expect(mocks.message).toHaveBeenCalledWith("流程已结束", {
      type: "warning"
    });
    expect(refresh).not.toHaveBeenCalled();
  });
});
