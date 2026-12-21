import { describe, expect, it, vi } from "vitest";

const { requestMock, uploadMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  uploadMock: vi.fn()
}));

vi.mock("@/utils/http", () => ({
  http: { request: requestMock, upload: uploadMock }
}));

import { pluginRuntimeApi } from "../pluginRuntime";

const QUIET_CONFIG = { skipErrorMessage: true };

describe("pluginRuntimeApi 查询端点", () => {
  it("list / health / retrieve 走 GET 与正确路径", () => {
    pluginRuntimeApi.list();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/xadmin/plugins",
      { params: {}, data: {} },
      QUIET_CONFIG
    );

    pluginRuntimeApi.health();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/xadmin/plugins/health",
      { params: {}, data: {} },
      QUIET_CONFIG
    );

    pluginRuntimeApi.retrieve("acme_api");
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/xadmin/plugins/acme_api",
      { params: {}, data: {} },
      QUIET_CONFIG
    );
  });
});

describe("pluginRuntimeApi 生命周期端点", () => {
  it("enable / disable / reload 走 POST 动作路径", () => {
    pluginRuntimeApi.enable("acme_api");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/xadmin/plugins/acme_api/enable",
      { params: {}, data: {} },
      QUIET_CONFIG
    );

    pluginRuntimeApi.disable("acme_api");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/xadmin/plugins/acme_api/disable",
      { params: {}, data: {} },
      QUIET_CONFIG
    );

    pluginRuntimeApi.reload("acme_api");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/xadmin/plugins/acme_api/reload",
      { params: {}, data: {} },
      QUIET_CONFIG
    );
  });
});

describe("pluginRuntimeApi 归档端点", () => {
  it("install 以 FormData 提交 file / enable / force", () => {
    const file = new File(["pkg"], "acme.xadminpkg");
    pluginRuntimeApi.install(file, { enable: true, force: false });

    const [url, params, form, config] = uploadMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/xadmin/plugins/install");
    expect(params).toEqual({});
    expect(form).toBeInstanceOf(FormData);
    expect(((form as FormData).get("file") as File).name).toBe(
      "acme.xadminpkg"
    );
    expect((form as FormData).get("enable")).toBe("true");
    expect((form as FormData).get("force")).toBe("false");
    expect(config).toEqual(QUIET_CONFIG);
  });

  it("install 缺省选项按 false 透传", () => {
    const file = new File(["pkg"], "acme.xadminpkg");
    pluginRuntimeApi.install(file);

    const [, , form] = uploadMock.mock.calls.at(-1)!;
    expect((form as FormData).get("enable")).toBe("false");
    expect((form as FormData).get("force")).toBe("false");
  });

  it("upgrade 以 FormData 仅提交 file", () => {
    const file = new File(["pkg"], "acme.xadminpkg");
    pluginRuntimeApi.upgrade(file);

    const [url, params, form, config] = uploadMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/xadmin/plugins/upgrade");
    expect(params).toEqual({});
    expect(form).toBeInstanceOf(FormData);
    expect(((form as FormData).get("file") as File).name).toBe(
      "acme.xadminpkg"
    );
    expect((form as FormData).get("enable")).toBeNull();
    expect(config).toEqual(QUIET_CONFIG);
  });
});

describe("pluginRuntimeApi 授权端点", () => {
  it("listGrants 走 GET 授权路径", () => {
    pluginRuntimeApi.listGrants("acme_api");
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/xadmin/plugins/acme_api/grants",
      { params: {}, data: {} },
      QUIET_CONFIG
    );
  });

  it("setGrants 走 PUT 授权路径并提交 permissions 与可选 reason", () => {
    pluginRuntimeApi.setGrants(
      "acme_api",
      ["extension.register", "data.read"],
      " 从市场安装 "
    );
    expect(requestMock).toHaveBeenLastCalledWith(
      "put",
      "/api/xadmin/plugins/acme_api/grants",
      {
        params: {},
        data: {
          permissions: ["extension.register", "data.read"],
          reason: "从市场安装"
        }
      },
      QUIET_CONFIG
    );

    pluginRuntimeApi.setGrants("acme_api", []);
    expect(requestMock).toHaveBeenLastCalledWith(
      "put",
      "/api/xadmin/plugins/acme_api/grants",
      { params: {}, data: { permissions: [] } },
      QUIET_CONFIG
    );
  });
});
