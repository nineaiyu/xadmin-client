import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";

import { usePermissionStoreHook } from "@/store/modules/permission";
import { hasAuth } from "../auth";

describe("hasAuth", () => {
  beforeEach(() => {
    // hasAuth 经 usePermissionStoreHook 读取全局 store 实例，测试沿用同一实例
    setActivePinia(createPinia());
    usePermissionStoreHook().permissionAuths = {};
  });

  it("已授权的权限码返回 true", () => {
    usePermissionStoreHook().handleWholeAuths(["list:SystemUser"]);
    expect(hasAuth("list:SystemUser")).toBe(true);
  });

  it("未授权的权限码归一为 false（不透传 undefined）", () => {
    usePermissionStoreHook().handleWholeAuths(["list:SystemUser"]);
    expect(hasAuth("create:SystemUser")).toBe(false);
  });

  it("空权限码返回 false", () => {
    expect(hasAuth("")).toBe(false);
  });
});
