import { beforeEach, describe, expect, it, vi } from "vitest";

const { messageMock, announceMock } = vi.hoisted(() => ({
  messageMock: vi.fn(),
  announceMock: vi.fn()
}));

vi.mock("@/utils/message", () => ({ message: messageMock }));
vi.mock("@/utils/announcer", () => ({ announce: announceMock }));
// 文案走词条：mock 成 key 便于断言（不耦合具体译文）
vi.mock("@/plugins/i18n", () => ({
  transformI18n: (key: string) => `i18n:${key}`
}));

import {
  notifyTransportError,
  resolveDetailOrFallback,
  resolveTransportErrorText
} from "./transportError";

beforeEach(() => {
  messageMock.mockClear();
  announceMock.mockClear();
});

describe("传输层错误文案归一", () => {
  it("网络中断（ERR_NETWORK / Network Error）走网络词条", () => {
    expect(resolveTransportErrorText({ code: "ERR_NETWORK" })).toBe(
      "i18n:http.networkError"
    );
    expect(resolveTransportErrorText(new Error("Network Error"))).toBe(
      "i18n:http.networkError"
    );
  });

  it("超时（ECONNABORTED / timeout of Nms exceeded）走超时词条", () => {
    expect(resolveTransportErrorText({ code: "ECONNABORTED" })).toBe(
      "i18n:http.timeout"
    );
    expect(
      resolveTransportErrorText(new Error("timeout of 60000ms exceeded"))
    ).toBe("i18n:http.timeout");
  });

  it("无法归类的异常保留原文（保留排查信息，不吞成通用文案）", () => {
    expect(resolveTransportErrorText(new Error("socket hang up"))).toBe(
      "socket hang up"
    );
  });

  it("空异常（无 message / code）走通用失败词条，不弹空提示", () => {
    expect(resolveTransportErrorText({})).toBe("i18n:http.requestFailed");
    expect(resolveTransportErrorText(undefined)).toBe(
      "i18n:http.requestFailed"
    );
  });

  it("toast 与读屏播报使用同一文案", () => {
    notifyTransportError(new Error("Network Error"));
    expect(messageMock).toHaveBeenCalledWith("i18n:http.networkError", {
      type: "error"
    });
    expect(announceMock).toHaveBeenCalledWith("i18n:http.networkError");
  });
});

describe("业务 detail 缺失时的兜底", () => {
  it("有 detail 时原样返回（后端文案优先）", () => {
    expect(resolveDetailOrFallback("令牌已过期", "http.sessionExpired")).toBe(
      "令牌已过期"
    );
  });

  it("空串 / 纯空白按词条兜底，避免零字提示框", () => {
    expect(resolveDetailOrFallback("", "http.sessionExpired")).toBe(
      "i18n:http.sessionExpired"
    );
    expect(resolveDetailOrFallback("  ", "http.sessionExpired")).toBe(
      "i18n:http.sessionExpired"
    );
  });
});
