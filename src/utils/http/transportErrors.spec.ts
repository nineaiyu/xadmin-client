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

const { redirectToModuleDisabledMock } = vi.hoisted(() => ({
  redirectToModuleDisabledMock: vi.fn()
}));
vi.mock("./redirect", () => ({
  redirectToLogin: vi.fn(),
  redirectToModuleDisabled: redirectToModuleDisabledMock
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

describe("PureHttp skipErrorMessage 跳过全局错误提示", () => {
  beforeEach(() => {
    instanceMock.request.mockReset();
    elMessageMock.mockClear();
    redirectToModuleDisabledMock.mockClear();
  });

  it("400 业务失败：仅 reject，不弹全局提示", async () => {
    const body = { code: 1001, detail: "归档损坏" };
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 400,
        statusText: "Bad Request",
        headers: {},
        data: body
      }
    });

    await expect(
      http.get("/api/xadmin/plugins/health", undefined, {
        skipErrorMessage: true
      })
    ).rejects.toEqual(body);

    expect(elMessageMock).not.toHaveBeenCalled();
  });

  it("默认兜底（409）：仅 reject，不弹全局提示", async () => {
    const body = { code: 1009, detail: "目标已存在" };
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 409,
        statusText: "Conflict",
        headers: {},
        data: body
      }
    });

    await expect(
      http.post("/api/xadmin/plugins/acme/enable", undefined, {
        skipErrorMessage: true
      })
    ).rejects.toEqual(body);

    expect(elMessageMock).not.toHaveBeenCalled();
  });

  it("网络中断：仅 reject，不弹全局提示", async () => {
    const networkError = Object.assign(new Error("Network Error"), {
      code: "ERR_NETWORK"
    });
    instanceMock.request.mockRejectedValueOnce(networkError);

    await expect(
      http.get("/api/xadmin/plugins", undefined, { skipErrorMessage: true })
    ).rejects.toBe(networkError);

    expect(elMessageMock).not.toHaveBeenCalled();
  });

  it("404 + code=1001 带跳过标记：不误判模块停用（不提示、不跳转）", async () => {
    const body = { code: 1001, detail: "插件不存在" };
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 404,
        statusText: "Not Found",
        headers: {},
        data: body
      }
    });

    await expect(
      http.get("/api/xadmin/plugins/missing", undefined, {
        skipErrorMessage: true
      })
    ).rejects.toEqual(body);

    expect(elMessageMock).not.toHaveBeenCalled();
    expect(redirectToModuleDisabledMock).not.toHaveBeenCalled();
  });

  it("未声明 skipErrorMessage 时保持原有全局提示", async () => {
    instanceMock.request.mockRejectedValueOnce({
      response: {
        status: 400,
        statusText: "Bad Request",
        headers: {},
        data: { code: 1001, detail: "参数不合法" }
      }
    });

    await expect(http.get("/api/demo")).rejects.toBeTruthy();

    expect(elMessageMock).toHaveBeenCalledWith("参数不合法", {
      type: "error"
    });
  });
});
