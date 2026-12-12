import { describe, expect, it, vi } from "vitest";

import { isEmptyDirectory, resolveComponentKey } from "./resolve-component";

const KEYS = [
  "/src/views/settings/message/components/MessageTemplatePanel.vue",
  "/src/views/settings/message/index.vue",
  "/src/views/settings/security/index.vue",
  "/src/views/system/user/index.vue",
  "/src/views/system/notice/index.vue",
  "/src/views/welcome/index.vue",
  "/src/extensions/demo-portal/index.vue",
  "/src/extensions/demo-portal/reports/index.vue"
];

describe("resolveComponentKey", () => {
  it("目录下存在排序更靠前的其它文件时，命中目录 index 而非劫持文件", () => {
    expect(resolveComponentKey("settings/message", KEYS)).toBe(
      KEYS.indexOf("/src/views/settings/message/index.vue")
    );
  });

  it("命中结果不受 keys 顺序影响", () => {
    const reversed = [...KEYS].reverse();
    expect(resolveComponentKey("settings/message", reversed)).toBe(
      reversed.indexOf("/src/views/settings/message/index.vue")
    );
  });

  it("显式 /index 片段精确命中", () => {
    expect(resolveComponentKey("settings/security/index", KEYS)).toBe(
      KEYS.indexOf("/src/views/settings/security/index.vue")
    );
  });

  it("带扩展名与 /src/views 前缀均精确命中", () => {
    expect(resolveComponentKey("/src/views/welcome/index.vue", KEYS)).toBe(
      KEYS.indexOf("/src/views/welcome/index.vue")
    );
  });

  it("无 component 时用 path 兜底（前导斜杠归一）", () => {
    expect(resolveComponentKey("/system/user", KEYS)).toBe(
      KEYS.indexOf("/src/views/system/user/index.vue")
    );
  });

  it("精确未命中时退化为历史包含匹配", () => {
    expect(resolveComponentKey("views/system/notice", KEYS)).toBe(
      KEYS.indexOf("/src/views/system/notice/index.vue")
    );
  });

  it("二开扩展目录片段命中 src/extensions", () => {
    expect(resolveComponentKey("extensions/demo-portal", KEYS)).toBe(
      KEYS.indexOf("/src/extensions/demo-portal/index.vue")
    );
    expect(resolveComponentKey("extensions/demo-portal/reports", KEYS)).toBe(
      KEYS.indexOf("/src/extensions/demo-portal/reports/index.vue")
    );
    expect(
      resolveComponentKey("/src/extensions/demo-portal/index.vue", KEYS)
    ).toBe(KEYS.indexOf("/src/extensions/demo-portal/index.vue"));
  });

  it("目录节点不解析页面组件（避免 path 兜底误绑子页面）", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(resolveComponentKey("/settings", KEYS, true)).toBe(-1);
    expect(resolveComponentKey("settings/security/index", KEYS, true)).toBe(-1);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("不存在与空值返回 -1", () => {
    expect(resolveComponentKey("system/notify/index", KEYS)).toBe(-1);
    expect(resolveComponentKey("", KEYS)).toBe(-1);
    expect(resolveComponentKey(undefined, KEYS)).toBe(-1);
  });
});

describe("isEmptyDirectory", () => {
  it("无子路由且无 component 视为空目录（不能按 path 猜页面）", () => {
    expect(isEmptyDirectory(undefined, false)).toBe(true);
    expect(isEmptyDirectory("", false)).toBe(true);
    expect(isEmptyDirectory("   ", false)).toBe(true);
  });

  it("配了 component 的叶子页面不是空目录", () => {
    expect(isEmptyDirectory("system/notice", false)).toBe(false);
  });

  it("有子路由的目录不是空目录（页面交给子路由渲染）", () => {
    expect(isEmptyDirectory(undefined, true)).toBe(false);
    expect(isEmptyDirectory("", true)).toBe(false);
  });

  it("非字符串 component 按未配置处理", () => {
    expect(isEmptyDirectory(null, false)).toBe(true);
    expect(isEmptyDirectory({}, false)).toBe(true);
  });
});
