import { beforeEach, describe, expect, it, vi } from "vitest";

const { instanceMock, elMessageMock, interceptorHooks } = vi.hoisted(() => {
  const request = vi.fn();
  const instance = {
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() }
    },
    request
  };
  // 捕获注册进来的请求拦截器，供刷新重放用例直接驱动
  const interceptorHooks = {
    requestResolved: undefined as ((config: unknown) => unknown) | undefined
  };
  instance.interceptors.request.use.mockImplementation((cb: unknown) => {
    interceptorHooks.requestResolved =
      cb as typeof interceptorHooks.requestResolved;
  });
  return {
    instanceMock: { instance, request },
    elMessageMock: vi.fn(),
    interceptorHooks
  };
});

const { refreshAccessTokenMock, redirectToLoginMock } = vi.hoisted(() => ({
  refreshAccessTokenMock: vi.fn(),
  redirectToLoginMock: vi.fn()
}));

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
  isCookieAuthSession: vi.fn(() => false)
}));

vi.mock("@/utils/message", () => ({
  message: elMessageMock
}));

vi.mock("@/utils/captchaSignal/env", () => ({
  getCaptchaFingerprint: () => "test-fp"
}));

vi.mock("../progress", () => ({
  default: { start: vi.fn(), done: vi.fn() }
}));

vi.mock("@pureadmin/utils", () => ({
  buildUUID: vi.fn(),
  downloadByData: vi.fn()
}));

// http 层文案走词条（transportError 引用 transformI18n）：mock 掉避免拉入 i18n 装配
vi.mock("@/plugins/i18n", () => ({
  transformI18n: (key: string) => key
}));

vi.mock("./refreshToken", () => ({
  refreshAccessToken: refreshAccessTokenMock
}));

vi.mock("./redirect", () => ({
  redirectToLogin: redirectToLoginMock,
  redirectToModuleDisabled: vi.fn()
}));

import { getRefreshToken, getToken } from "@/utils/auth";
// 引入即注册拦截器（请求拦截器由上方 mock 捕获）
import "./index";

/** 排空微任务与宏任务：让上一用例的刷新收尾（复位「刷新中」标记的 finally）落地 */
const flushAsync = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** 驱动一次请求拦截（无 access token 的普通业务请求） */
const driveRequest = (url = "/api/identity/user") => {
  const config = {
    method: "get",
    url,
    headers: {} as Record<string, string>
  };
  return interceptorHooks.requestResolved?.(config) as Promise<{
    headers: Record<string, string>;
  }>;
};

describe("PureHttp 刷新成功后重放排队请求", () => {
  beforeEach(async () => {
    await flushAsync();
    refreshAccessTokenMock.mockReset();
    redirectToLoginMock.mockClear();
    elMessageMock.mockClear();
    vi.mocked(getToken).mockReset().mockReturnValue("");
    vi.mocked(getRefreshToken).mockReset().mockReturnValue("refresh-old");
  });

  it("首个请求触发刷新，排队请求在新 token 就绪后带 Authorization 重放", async () => {
    refreshAccessTokenMock.mockResolvedValue({
      ok: true,
      data: { access: "access-2", refresh: "refresh-2" }
    });

    const first = driveRequest();
    const second = driveRequest();

    await expect(first).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-2" }
    });
    await expect(second).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-2" }
    });
    expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1);
    expect(redirectToLoginMock).not.toHaveBeenCalled();
    expect(elMessageMock).not.toHaveBeenCalled();
  });

  it("刷新在途期间到达的请求只排队，不重复打刷新接口", async () => {
    let release: (outcome: unknown) => void = () => undefined;
    refreshAccessTokenMock.mockReturnValue(
      new Promise(resolve => {
        release = resolve;
      })
    );

    const first = driveRequest();
    const second = driveRequest();
    const third = driveRequest();

    await flushAsync();
    // 三个请求共享同一次刷新
    expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1);

    release({ ok: true, data: { access: "access-3", refresh: "refresh-3" } });

    await expect(first).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-3" }
    });
    await expect(second).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-3" }
    });
    await expect(third).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-3" }
    });
  });

  it("刷新落定后到达的请求直接用新 token，不再排队", async () => {
    refreshAccessTokenMock.mockResolvedValue({
      ok: true,
      data: { access: "access-4", refresh: "refresh-4" }
    });

    await expect(driveRequest()).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-4" }
    });

    // 本地已有 token：不再触发刷新
    vi.mocked(getToken).mockReturnValue("access-4");
    await expect(driveRequest()).resolves.toMatchObject({
      headers: { Authorization: "Bearer access-4" }
    });
    expect(refreshAccessTokenMock).toHaveBeenCalledTimes(1);
  });
});
