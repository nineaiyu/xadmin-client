import { beforeEach, describe, expect, it, vi } from "vitest";

const { instanceMock } = vi.hoisted(() => {
  const request = vi.fn();
  return {
    instanceMock: {
      instance: {
        interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
        request
      },
      request
    }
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

vi.mock("@/utils/message", () => ({ message: vi.fn() }));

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

describe("PureHttp 下载超时", () => {
  beforeEach(() => {
    instanceMock.request.mockReset();
  });

  it("下载沿用 10 分钟超时，且调用方可按 config 覆盖", async () => {
    instanceMock.request.mockResolvedValue({
      data: new Blob(["xlsx"]),
      headers: { get: () => null }
    });

    await http.download("/api/system/export", { type: "xlsx" });
    expect(instanceMock.request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        responseType: "blob",
        timeout: 600000
      })
    );

    await http.download(
      "/api/system/export",
      { type: "xlsx" },
      { timeout: 30000 }
    );
    expect(instanceMock.request).toHaveBeenLastCalledWith(
      expect.objectContaining({ timeout: 30000 })
    );
  });

  it("autoDownload 同样走 10 分钟超时（不沿用 60s 全局超时）", async () => {
    instanceMock.request.mockResolvedValue({
      data: new Blob(["xlsx"]),
      headers: {
        get: (name: string) =>
          name === "content-disposition"
            ? "attachment; filename=export.xlsx"
            : "application/octet-stream"
      }
    });

    await http.autoDownload("/api/system/export-data", undefined, {});
    expect(instanceMock.request).toHaveBeenCalledWith(
      expect.objectContaining({ responseType: "blob", timeout: 600000 })
    );
  });
});
