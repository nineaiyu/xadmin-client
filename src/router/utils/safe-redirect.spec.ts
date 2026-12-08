import { describe, expect, it } from "vitest";
import { safeRedirectTarget } from "./safe-redirect";

describe("safeRedirectTarget", () => {
  it("只接受站内绝对路径，拒绝协议相对与外部 URL", () => {
    expect(safeRedirectTarget("/system/user", "/")).toBe("/system/user");
    expect(safeRedirectTarget("//evil.example", "/")).toBe("/");
    expect(safeRedirectTarget("https://evil.example", "/")).toBe("/");
    expect(safeRedirectTarget("", "/welcome")).toBe("/welcome");
    expect(safeRedirectTarget(null, "/welcome")).toBe("/welcome");
  });

  it("指向登录页自身的目标回退，防止 redirect 参数自嵌套循环", () => {
    expect(safeRedirectTarget("/login", "/")).toBe("/");
    expect(safeRedirectTarget("/login?redirect=/login", "/")).toBe("/");
    expect(safeRedirectTarget("/login#x", "/welcome")).toBe("/welcome");
    expect(safeRedirectTarget("/login-record", "/")).toBe("/login-record");
  });
});
