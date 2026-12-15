import { beforeEach, describe, expect, it, vi } from "vitest";

const { instanceMock, elMessageMock } = vi.hoisted(() => {
  const request = vi.fn();
  return {
    instanceMock: {
      instance: {
        interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
        request
      },
      request
    },
    elMessageMock: vi.fn()
  };
});

vi.mock("axios", () => ({
  default: {
    create: vi.fn(() => instanceMock.instance),
    isCancel: vi.fn(() => false)
  }
}));

vi.mock("@/utils/auth", () => ({
  formatToken: (token: string) => `Bearer ${token}`,
  getToken: vi.fn(() => ""),
  getRefreshToken: vi.fn(() => ""),
  remoteAccessToken: vi.fn(),
  removeToken: vi.fn(),
  setApiLanguage: vi.fn(),
  setToken: vi.fn(),
  isCookieAuthSession: vi.fn(() => false),
  hasSession: vi.fn(() => false)
}));

vi.mock("@/utils/message", () => ({
  message: elMessageMock
}));

vi.mock("@/components/ReMfaConfirm", () => ({ confirmMfa: vi.fn() }));
vi.mock("../progress", () => ({
  default: { start: vi.fn(), done: vi.fn() }
}));
vi.mock("@/plugins/i18n", () => ({
  transformI18n: (key: string) => `i18n:${key}`
}));
vi.mock("@pureadmin/utils", () => ({
  buildUUID: vi.fn(() => "uuid-123"),
  downloadByData: vi.fn()
}));

import { http } from "./index";

describe("PureHttp 默认错误兜底", () => {
  beforeEach(() => {
    instanceMock.request.mockReset();
    elMessageMock.mockClear();
  });

  it("未命中策略且缺 detail 时用词条兜底，不透出英文 statusText", async () => {
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 409,
        statusText: "Conflict",
        headers: {},
        data: {}
      }
    });

    await expect(
      http.request("delete", "/api/demo/book/1", {})
    ).rejects.toBeTruthy();

    expect(elMessageMock).toHaveBeenCalledWith("i18n:http.requestFailed", {
      type: "error"
    });
  });

  it("有后端 detail 时优先展示 detail", async () => {
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 409,
        statusText: "Conflict",
        headers: {},
        data: { code: 1009, detail: "该书籍已借出，无法删除" }
      }
    });

    await expect(
      http.request("delete", "/api/demo/book/2", {})
    ).rejects.toBeTruthy();

    expect(elMessageMock).toHaveBeenCalledWith("该书籍已借出，无法删除", {
      type: "error"
    });
  });
});

describe("PureHttp 错误体契约", () => {
  beforeEach(() => {
    instanceMock.request.mockReset();
    elMessageMock.mockClear();
  });

  it("blob 响应未命中策略时以 {code, detail} 拒绝，不透出 Blob 给调用方", async () => {
    // 下载链路（responseType: blob）命中 5xx：无对应策略，走默认兜底
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 500,
        statusText: "Internal Server Error",
        headers: {},
        data: new Blob(
          [JSON.stringify({ code: 1050, detail: "导出服务异常，请稍后重试" })],
          { type: "application/json" }
        )
      }
    });

    const rejected = await http
      .download("/api/system/export", { type: "xlsx" })
      .catch((error: unknown) => error);

    expect(rejected).not.toBeInstanceOf(Blob);
    expect(rejected).toMatchObject({
      code: 1050,
      detail: "导出服务异常，请稍后重试"
    });
    expect(elMessageMock).toHaveBeenCalledWith("导出服务异常，请稍后重试", {
      type: "error"
    });
  });
});

describe("PureHttp 无响应错误提示", () => {
  beforeEach(() => {
    instanceMock.request.mockReset();
    elMessageMock.mockReset();
  });

  it("网络中断：提示本地化文案，不透出 axios 英文原文", async () => {
    instanceMock.request.mockRejectedValueOnce(
      Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" })
    );

    await expect(http.get("/api/identity/user")).rejects.toBeTruthy();

    expect(elMessageMock).toHaveBeenCalledWith("i18n:http.networkError", {
      type: "error"
    });
  });
});
