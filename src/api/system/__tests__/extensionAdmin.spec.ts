import { describe, expect, it, vi } from "vitest";

const { requestMock, uploadMock } = vi.hoisted(() => ({
  requestMock: vi.fn(),
  uploadMock: vi.fn()
}));

vi.mock("@/utils/http", () => ({
  http: { request: requestMock, upload: uploadMock }
}));

import { extensionAdminApi } from "../extensionAdmin";

const QUIET_CONFIG = { skipErrorMessage: true };

describe("extensionAdminApi 查询端点", () => {
  it("list 走 GET 与扩展管理路径", () => {
    extensionAdminApi.list();
    expect(requestMock).toHaveBeenLastCalledWith(
      "get",
      "/api/xadmin/extensions-admin",
      { params: {}, data: {} },
      QUIET_CONFIG
    );
  });
});

describe("extensionAdminApi 安装端点", () => {
  it("install 以 FormData 提交 file / force", () => {
    const file = new File(["zip"], "acme.zip");
    extensionAdminApi.install(file, { force: true });

    const [url, params, form, config] = uploadMock.mock.calls.at(-1)!;
    expect(url).toBe("/api/xadmin/extensions-admin/install");
    expect(params).toEqual({});
    expect(form).toBeInstanceOf(FormData);
    expect(((form as FormData).get("file") as File).name).toBe("acme.zip");
    expect((form as FormData).get("force")).toBe("true");
    expect(config).toEqual(QUIET_CONFIG);
  });

  it("install 缺省选项按 false 透传", () => {
    const file = new File(["zip"], "acme.zip");
    extensionAdminApi.install(file);

    const [, , form] = uploadMock.mock.calls.at(-1)!;
    expect((form as FormData).get("force")).toBe("false");
  });
});

describe("extensionAdminApi 移除端点", () => {
  it("remove 走 POST 并提交 id 与 version", () => {
    extensionAdminApi.remove("acme_ext", "1.0.0");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/xadmin/extensions-admin/remove",
      { params: {}, data: { id: "acme_ext", version: "1.0.0" } },
      QUIET_CONFIG
    );
  });

  it("remove 省略 version 时只提交 id", () => {
    extensionAdminApi.remove("acme_ext");
    expect(requestMock).toHaveBeenLastCalledWith(
      "post",
      "/api/xadmin/extensions-admin/remove",
      { params: {}, data: { id: "acme_ext" } },
      QUIET_CONFIG
    );
  });
});
