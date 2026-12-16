import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent } from "vue";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  message: vi.fn(),
  copyText: vi.fn(),
  handleOperation: vi.fn()
}));

vi.mock("vue-i18n", () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.mock("@/utils/message", () => ({ message: mocks.message }));
vi.mock("@/utils/clipboard", () => ({ copyText: mocks.copyText }));
vi.mock("@/components/RePlusPage", () => ({
  handleOperation: mocks.handleOperation
}));
vi.mock("@/api/mfa", () => ({
  otpStatusApi: vi.fn(),
  otpStartApi: vi.fn(),
  otpConfirmApi: vi.fn(),
  otpCloseApi: vi.fn(),
  otpOpenApi: vi.fn(),
  otpTestApi: vi.fn(),
  otpDisableApi: vi.fn(),
  recoveryCodesStatusApi: vi.fn(),
  recoveryCodesRegenerateApi: vi.fn()
}));

import {
  otpConfirmApi,
  otpDisableApi,
  otpOpenApi,
  otpStartApi,
  otpStatusApi,
  otpTestApi,
  recoveryCodesRegenerateApi,
  recoveryCodesStatusApi
} from "@/api/mfa";
import { useMfaPanel } from "../useMfaPanel";

type MfaPanel = ReturnType<typeof useMfaPanel>;

/** 已装载完毕的面板实例（onMounted 只在组件上下文内生效，故挂一个空渲染组件承载） */
const mountPanel = async (): Promise<MfaPanel> => {
  let panel!: MfaPanel;
  mount(
    defineComponent({
      setup() {
        panel = useMfaPanel();
        return () => null;
      }
    })
  );
  await flushPromises();
  return panel;
};

const statusResult = (over: Record<string, unknown> = {}) => ({
  code: 1000,
  detail: "ok",
  data: { enabled: false, bound: false, phone: "", email: "", ...over }
});

/** handleOperation 的配置项（关闭 / 解绑 / 重新生成都是敏感操作，成败回调由它驱动） */
const lastOperation = () =>
  mocks.handleOperation.mock.calls.at(-1)![0] as {
    apiReq?: Promise<unknown>;
    success?: (res?: { data?: Record<string, unknown> }) => void;
    requestEnd?: () => void;
  };

beforeEach(() => {
  mocks.message.mockReset();
  mocks.copyText.mockReset();
  mocks.handleOperation.mockReset();
  vi.mocked(otpStatusApi)
    .mockReset()
    .mockResolvedValue(statusResult() as never);
  vi.mocked(otpStartApi).mockReset();
  vi.mocked(otpConfirmApi).mockReset();
  vi.mocked(otpOpenApi)
    .mockReset()
    .mockResolvedValue({
      code: 1000,
      detail: "ok"
    } as never);
  vi.mocked(otpTestApi)
    .mockReset()
    .mockResolvedValue({
      code: 1000,
      detail: "ok"
    } as never);
  vi.mocked(otpDisableApi)
    .mockReset()
    .mockResolvedValue({
      code: 1000,
      detail: "ok"
    } as never);
  vi.mocked(recoveryCodesStatusApi)
    .mockReset()
    .mockResolvedValue({
      code: 1000,
      detail: "ok",
      data: { remaining: 8 }
    } as never);
  vi.mocked(recoveryCodesRegenerateApi).mockReset();
});

describe("useMfaPanel 状态加载", () => {
  it("挂载即加载状态：未绑定时不查询恢复码剩余数量", async () => {
    const panel = await mountPanel();

    expect(otpStatusApi).toHaveBeenCalledTimes(1);
    expect(panel.statusLoading.value).toBe(false);
    expect(panel.statusLoadFailed.value).toBe(false);
    expect(panel.statusText()).toBe("mfa.otpDisabled");
    expect(recoveryCodesStatusApi).not.toHaveBeenCalled();
  });

  it("已绑定态加载恢复码剩余数量并给出展示文案", async () => {
    vi.mocked(otpStatusApi).mockResolvedValue(
      statusResult({ enabled: true, bound: true }) as never
    );
    const panel = await mountPanel();

    expect(panel.statusText()).toBe("mfa.otpEnabled");
    expect(recoveryCodesStatusApi).toHaveBeenCalledTimes(1);
    expect(panel.recoveryRemaining.value).toBe(8);
    expect(panel.recoveryRemainText.value).toBe("8");
  });

  it("业务码失败进入错误态（不落到未绑定）", async () => {
    vi.mocked(otpStatusApi).mockResolvedValue({
      code: 1001,
      detail: "无权访问"
    } as never);
    const panel = await mountPanel();

    expect(panel.statusLoadFailed.value).toBe(true);
    expect(panel.statusLoading.value).toBe(false);
    // 错误态下状态保持初值：绑定入口由调用方按 statusLoadFailed 禁用
    expect(panel.statusText()).toBe("mfa.otpDisabled");
  });

  it("请求异常同样进入错误态（可重试）", async () => {
    vi.mocked(otpStatusApi).mockRejectedValue(new Error("network"));
    const panel = await mountPanel();

    expect(panel.statusLoadFailed.value).toBe(true);
    expect(panel.statusLoading.value).toBe(false);
  });
});

describe("useMfaPanel 绑定流程", () => {
  it("发起绑定成功：填入密钥与 otpauth URI", async () => {
    vi.mocked(otpStartApi).mockResolvedValue({
      code: 1000,
      detail: "ok",
      data: { secret: "SECRET", uri: "otpauth://totp/x" }
    } as never);
    const panel = await mountPanel();

    panel.handleStartBind();
    await flushPromises();

    expect(panel.bindInfo.value).toEqual({
      secret: "SECRET",
      uri: "otpauth://totp/x"
    });
    expect(panel.bindLoading.value).toBe(false);
  });

  it("发起绑定业务码失败：保留输入步骤并提示服务端原因", async () => {
    vi.mocked(otpStartApi).mockResolvedValue({
      code: 1001,
      detail: "已有待确认绑定"
    } as never);
    const panel = await mountPanel();

    panel.handleStartBind();
    await flushPromises();

    expect(panel.bindInfo.value).toBeNull();
    expect(mocks.message).toHaveBeenCalledWith("已有待确认绑定", {
      type: "warning"
    });
  });

  it("确认绑定时动态码为空：提示后不发请求", async () => {
    const panel = await mountPanel();

    panel.handleConfirmBind();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledWith("mfa.codeRequired", {
      type: "warning"
    });
    expect(otpConfirmApi).not.toHaveBeenCalled();
  });

  it("确认绑定成功：清空输入、回刷状态并展示一次性恢复码", async () => {
    vi.mocked(otpConfirmApi).mockResolvedValue({
      code: 1000,
      detail: "绑定成功",
      data: { recovery_codes: ["r1", "r2"] }
    } as never);
    const panel = await mountPanel();
    panel.code.value = "123456";

    panel.handleConfirmBind();
    await flushPromises();

    expect(otpConfirmApi).toHaveBeenCalledWith({ code: "123456" });
    expect(mocks.message).toHaveBeenCalledWith("绑定成功", { type: "success" });
    expect(panel.code.value).toBe("");
    expect(panel.bindInfo.value).toBeNull();
    expect(otpStatusApi).toHaveBeenCalledTimes(2);
    expect(panel.recoveryCodes.value).toEqual(["r1", "r2"]);
    expect(panel.recoveryDialogVisible.value).toBe(true);
  });

  it("确认绑定业务码失败：提示服务端原因且不弹恢复码", async () => {
    vi.mocked(otpConfirmApi).mockResolvedValue({
      code: 1001,
      detail: "动态码错误"
    } as never);
    const panel = await mountPanel();
    panel.code.value = "000000";

    panel.handleConfirmBind();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledWith("动态码错误", {
      type: "warning"
    });
    expect(panel.recoveryDialogVisible.value).toBe(false);
  });
});

describe("useMfaPanel 开关与解绑", () => {
  it("重新开启：动态码为空时提示后不发请求", async () => {
    const panel = await mountPanel();

    panel.handleOpen();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledWith("mfa.codeRequired", {
      type: "warning"
    });
    expect(otpOpenApi).not.toHaveBeenCalled();
  });

  it("重新开启成功：清空动态码并回刷状态", async () => {
    const panel = await mountPanel();
    panel.verifyCode.value = "654321";

    panel.handleOpen();
    await flushPromises();

    expect(otpOpenApi).toHaveBeenCalledWith({ code: "654321" });
    expect(panel.verifyCode.value).toBe("");
    expect(otpStatusApi).toHaveBeenCalledTimes(2);
    expect(panel.openLoading.value).toBe(false);
  });

  it("自检失败：提示服务端原因且不改动动态码输入", async () => {
    vi.mocked(otpTestApi).mockResolvedValue({
      code: 1001,
      detail: "动态码错误"
    } as never);
    const panel = await mountPanel();
    panel.verifyCode.value = "111111";

    panel.handleTest();
    await flushPromises();

    expect(mocks.message).toHaveBeenCalledWith("动态码错误", {
      type: "warning"
    });
    expect(panel.verifyCode.value).toBe("111111");
    expect(panel.testLoading.value).toBe(false);
  });

  it("关闭与解绑都走 handleOperation，成功后回刷状态", async () => {
    const panel = await mountPanel();

    panel.handleClose();
    expect(otpDisableApi).not.toHaveBeenCalled();
    lastOperation().success!();
    await flushPromises();
    expect(otpStatusApi).toHaveBeenCalledTimes(2);

    panel.handleDisable();
    expect(mocks.handleOperation).toHaveBeenCalledTimes(2);
    expect(otpDisableApi).toHaveBeenCalledTimes(1);
    lastOperation().success!();
    await flushPromises();
    expect(otpStatusApi).toHaveBeenCalledTimes(3);
  });
});

describe("useMfaPanel 恢复码", () => {
  it("重新生成成功：刷新剩余数量并展示新明文", async () => {
    vi.mocked(otpStatusApi).mockResolvedValue(
      statusResult({ enabled: true, bound: true }) as never
    );
    vi.mocked(recoveryCodesRegenerateApi).mockResolvedValue({
      code: 1000,
      detail: "ok",
      data: { recovery_codes: ["n1", "n2"] }
    } as never);
    const panel = await mountPanel();
    vi.mocked(recoveryCodesStatusApi).mockClear();

    panel.handleRegenerate();
    expect(panel.regenerateLoading.value).toBe(true);
    expect(mocks.handleOperation).toHaveBeenCalledTimes(1);
    const operation = lastOperation();
    operation.success!({ data: { recovery_codes: ["n1", "n2"] } });
    operation.requestEnd!();
    await flushPromises();

    expect(recoveryCodesStatusApi).toHaveBeenCalledTimes(1);
    expect(panel.regenerateLoading.value).toBe(false);
    expect(panel.recoveryCodes.value).toEqual(["n1", "n2"]);
    expect(panel.recoveryDialogVisible.value).toBe(true);
  });

  it("重新生成响应无明文：只刷新数量，不弹回收码弹层", async () => {
    vi.mocked(otpStatusApi).mockResolvedValue(
      statusResult({ bound: true }) as never
    );
    const panel = await mountPanel();

    panel.handleRegenerate();
    const operation = lastOperation();
    operation.success!({ data: { recovery_codes: [] } });
    operation.requestEnd!();
    await flushPromises();

    expect(panel.recoveryDialogVisible.value).toBe(false);
    expect(recoveryCodesStatusApi).toHaveBeenCalledTimes(2);
  });

  it("复制全部：按行拼接当前展示的恢复码", async () => {
    const panel = await mountPanel();
    panel.recoveryCodes.value = ["c1", "c2"];

    panel.handleCopyCodes();

    expect(mocks.copyText).toHaveBeenCalledWith("c1\nc2");
  });
});
