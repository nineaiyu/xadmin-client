import { describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import type { VNode } from "vue";

const addDialogMock = vi.hoisted(() => vi.fn());
const messageMock = vi.hoisted(() => vi.fn());
const dialogFormOptions = vi.hoisted(() => ({
  current: null as Record<string, (...args: never[]) => unknown> | null
}));
const beforeSureStub = vi.hoisted(() => vi.fn());

vi.mock("@/components/ReDialog", () => ({ addDialog: addDialogMock }));
vi.mock("@/components/ReDialog/size", () => ({
  dialogSize: (size: string) => size
}));
vi.mock("@/hooks/useDialogForm", () => ({
  useDialogForm: (options: Record<string, (...args: never[]) => unknown>) => {
    dialogFormOptions.current = options;
    return { beforeSure: beforeSureStub };
  }
}));
vi.mock("@/utils/message", () => ({ message: messageMock }));
vi.mock("@/utils/dict", () => ({ statusTagProps: vi.fn(() => ({})) }));
vi.mock("@/utils/format", () => ({
  formatDateTime: (value: unknown) => `fmt(${value})`
}));

import { statusTagProps } from "@/utils/dict";
import { APPROVAL_STATUS_TAG_TYPE } from "../approvalHelpers";
import { openApprovalProgressDialog, openRejectReasonDialog } from "../dialogs";

/**
 * 审批中心弹窗工厂的口径：驳回原因弹窗的载荷读取 / 提交 / 成功与失败提示接线、
 * 关闭时清空输入；审批进度弹窗的标题与弹窗参数、目标对象变更对照、请求体快照、
 * 逐级步骤（状态 / 模式 / 候选人 / 处理人 / 意见 / 时间）的渲染。
 */

const t = (key: string, params?: object) =>
  params ? `${key}:${JSON.stringify(params)}` : key;

type DialogOptions = {
  title?: string;
  width?: unknown;
  draggable?: boolean;
  destroyOnClose?: boolean;
  closeOnClickModal?: boolean;
  hideFooter?: boolean;
  contentRenderer?: () => VNode;
  closeCallBack?: () => void;
  beforeSure?: unknown;
};

const lastDialog = () =>
  addDialogMock.mock.calls.at(-1)?.[0] as DialogOptions | undefined;

/** 挂载弹窗内容（contentRenderer 返回的 vnode 直接渲染） */
function mountContent(options: DialogOptions) {
  return mount({ render: () => options.contentRenderer?.() });
}

function openReject(overrides: Record<string, unknown> = {}) {
  const submit = vi.fn().mockResolvedValue({ code: 1000, detail: "" });
  const onSuccess = vi.fn();
  openRejectReasonDialog({
    t,
    title: "驳回审批",
    submit,
    onSuccess,
    ...overrides
  });
  return { submit, onSuccess, options: lastDialog()!, form: dialogFormOptions };
}

function openProgress(options: Record<string, unknown> = {}) {
  openApprovalProgressDialog({ t, no: "ABCD1234", steps: [], ...options });
  return lastDialog()!;
}

describe("驳回原因弹窗", () => {
  it("弹窗参数：标题 / 小尺寸 / 可拖拽 / 点遮罩不关闭，确定按钮走表单底座", () => {
    const { options } = openReject();

    expect(options.title).toBe("驳回审批");
    expect(options.width).toBe("sm");
    expect(options.draggable).toBe(true);
    expect(options.closeOnClickModal).toBe(false);
    expect(options.beforeSure).toBe(beforeSureStub);
    expect(typeof options.contentRenderer).toBe("function");
    expect(typeof options.closeCallBack).toBe("function");
  });

  it("载荷读取：空原因提示必填并保持弹窗；填写后返回 trim 结果", async () => {
    const { options, form } = openReject();
    const readPayload = form.current!.readPayload as () => string | null;

    expect(readPayload()).toBeNull();
    expect(messageMock).toHaveBeenCalledWith("approval.rejectReasonRequired", {
      type: "error"
    });

    const wrapper = mountContent(options);
    await wrapper.find("textarea").setValue("  已填原因  ");

    expect(readPayload()).toBe("已填原因");
  });

  it("表单内容：原因输入框按 3 行 / 200 字上限渲染", () => {
    const { options } = openReject();

    const textarea = mountContent(options).find("textarea");

    expect(textarea.exists()).toBe(true);
    expect(textarea.attributes("rows")).toBe("3");
    expect(textarea.attributes("maxlength")).toBe("200");
    expect(textarea.attributes("placeholder")).toBe(
      "approval.reasonPlaceholder"
    );
  });

  it("关闭弹窗时清空已填原因", async () => {
    const { options } = openReject();
    const wrapper = mountContent(options);
    await wrapper.find("textarea").setValue("已填原因");

    options.closeCallBack?.();
    await wrapper.vm.$nextTick();

    expect(
      (wrapper.find("textarea").element as HTMLTextAreaElement).value
    ).toBe("");
  });

  it("提交动作透传 trim 后的原因；成功与失败提示收口", async () => {
    const submit = vi.fn().mockResolvedValue({ code: 1000, detail: "" });
    const onSuccess = vi.fn();
    openRejectReasonDialog({ t, title: "驳回", submit, onSuccess });
    const form = dialogFormOptions.current!;

    await (form.submit as (reason: string) => Promise<unknown>)("理由");

    expect(submit).toHaveBeenCalledWith("理由");

    (form.onSuccess as (res: unknown) => void)({
      detail: "已驳回",
      data: { pk: 1 }
    });
    expect(messageMock).toHaveBeenCalledWith("已驳回", { type: "success" });
    expect(onSuccess).toHaveBeenCalledWith({
      detail: "已驳回",
      data: { pk: 1 }
    });

    (form.onSuccess as (res: unknown) => void)({});
    expect(messageMock).toHaveBeenCalledWith("results.success", {
      type: "success"
    });

    (form.onFail as (res: unknown) => void)({ detail: "服务端拒绝" });
    expect(messageMock).toHaveBeenCalledWith(
      'results.failedWithDetail:{"detail":"服务端拒绝"}',
      {
        type: "error"
      }
    );
  });
});

describe("审批进度弹窗", () => {
  it("弹窗参数：标题带单号 / 中尺寸 / 关闭即销毁 / 无底部按钮", () => {
    const options = openProgress();

    expect(options.title).toBe('approval.progressTitle:{"no":"ABCD1234"}');
    expect(options.width).toBe("md");
    expect(options.draggable).toBe(true);
    expect(options.destroyOnClose).toBe(true);
    expect(options.closeOnClickModal).toBe(false);
    expect(options.hideFooter).toBe(true);
  });

  it("目标对象变更对照：名称 / 变更前后事实，缺字段的条目被过滤", () => {
    const options = openProgress({
      snapshot: {
        name: "用户A",
        changes: [
          { field: "status", label: "状态", old: "启用", new: "禁用" },
          { label: "无字段" },
          { field: "remark", old: "", new: "x" }
        ]
      }
    });

    const wrapper = mountContent(options);
    const block = wrapper.find('[data-testid="approval-target-snapshot"]');

    expect(block.exists()).toBe(true);
    expect(block.text()).toContain("approval.target: 用户A");
    expect(block.text()).toContain("approval.targetChanges");
    expect(block.text()).toContain("状态");
    expect(block.text()).toContain("启用");
    expect(block.text()).toContain("→");
    expect(block.text()).toContain("禁用");
    expect(block.text()).not.toContain("无字段");
    // 旧值为空串时占位 "-"，字段名缺失时回退 field
    expect(block.text()).toContain("remark");
    expect(block.text()).toContain("-");
    expect(block.text()).toContain("x");
  });

  it("目标快照无变更时给出「无变更」文案", () => {
    const options = openProgress({
      snapshot: { name: "用户A", changes: [] }
    });

    const block = mountContent(options).find(
      '[data-testid="approval-target-snapshot"]'
    );

    expect(block.text()).toContain("approval.targetNoChanges");
    expect(block.text()).not.toContain("approval.targetChanges");
  });

  it("没有目标快照时不渲染对照区块", () => {
    const options = openProgress({ snapshot: null });

    expect(
      mountContent(options)
        .find('[data-testid="approval-target-snapshot"]')
        .exists()
    ).toBe(false);
  });

  it("请求体快照：非空时渲染格式化 JSON，空对象不渲染", () => {
    const options = openProgress({ params: { action: "delete", pk: 7 } });
    const details = mountContent(options).find(
      '[data-testid="approval-request-params"]'
    );

    expect(details.exists()).toBe(true);
    expect(details.text()).toContain("approval.requestParams");
    expect(details.find("pre").text()).toBe(
      JSON.stringify({ action: "delete", pk: 7 }, null, 2)
    );

    const emptyOptions = openProgress({ params: {} });
    expect(
      mountContent(emptyOptions)
        .find('[data-testid="approval-request-params"]')
        .exists()
    ).toBe(false);
  });

  it("逐级步骤：状态标签 / 审批模式 / 级别与名称 / 候选人 / 处理人 / 时间 / 意见", () => {
    const options = openProgress({
      steps: [
        {
          order: 1,
          name: "一级审批",
          status: "PENDING",
          approve_type: "OR",
          assignees: [{ username: "u1" }, { pk: 9 }],
          approver: { username: "handler" },
          acted_at: "2026-01-01T00:00:00Z",
          actions: [{ approver: { username: "u1" }, comment: "同意" }],
          comment: "请尽快"
        }
      ]
    });

    const text = mountContent(options).text();

    expect(statusTagProps).toHaveBeenCalledWith(
      "PENDING",
      APPROVAL_STATUS_TAG_TYPE
    );
    expect(text).toContain("approval.statusPENDING");
    expect(text).toContain("approval.modeOR");
    expect(text).toContain('approval.levelNo:{"n":1} · 一级审批');
    expect(text).toContain("approval.approver: u1, 9");
    expect(text).toContain(" · approval.handler: handler");
    expect(text).toContain(" · fmt(2026-01-01T00:00:00Z)");
    expect(text).toContain("approval.actedUsers: u1（同意）");
    expect(text).toContain("approval.stepComment: 请尽快");
    // OR 模式不渲染会签进度
    expect(text).not.toContain("approval.andProgress");
  });

  it("会签（AND）步骤渲染已审 / 应审人数；状态对象优先取 label", () => {
    const options = openProgress({
      steps: [
        {
          order: 2,
          status: { value: "APPROVED", label: "已通过" },
          approve_type: "AND",
          approved_count: 1,
          assignees: [{ username: "a" }, { username: "b" }]
        }
      ]
    });

    const text = mountContent(options).text();

    expect(text).toContain("已通过");
    expect(text).toContain("approval.modeAND");
    expect(text).toContain('approval.andProgress:{"done":1,"total":2}');
  });

  it("缺候选人 / 无动作记录 / 无意见时按占位与省略处理", () => {
    const options = openProgress({
      steps: [{ order: 3, approve_type: "OR" }]
    });

    const text = mountContent(options).text();

    expect(text).toContain("approval.approver: -");
    expect(text).not.toContain("approval.actedUsers");
    expect(text).not.toContain("approval.stepComment");
    expect(text).not.toContain("approval.handler");
  });
});
