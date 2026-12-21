import { describe, expect, it } from "vitest";

import {
  flatMenuTree,
  formatMenuPath,
  matchMenuKeyword,
  mergeMenuPath
} from "../menuSearchFilter";
import type { optionsItem } from "../types";

const menu = (
  path: string,
  title: string,
  icon?: string,
  children: optionsItem[] = []
): optionsItem => ({ path, type: "history", meta: { title, icon }, children });

describe("菜单检索匹配", () => {
  it("扁平化后只保留叶子节点，无图标叶子继承父级图标", () => {
    const tree = [
      menu("/system", "系统", "ep/setting", [
        menu("/system/user", "用户管理"),
        menu("/system/role", "角色管理", "ep/user")
      ]),
      menu("/welcome", "首页", "ep/home")
    ];
    const flat = flatMenuTree(tree);
    expect(flat.map(item => item.path)).toEqual([
      "/system/user",
      "/system/role",
      "/welcome"
    ]);
    expect(flat[0].meta?.icon).toBe("ep/setting");
    // 叶子自身已有图标时不覆盖
    expect(flat[1].meta?.icon).toBe("ep/user");
    // 完整菜单路径：从根到叶（顶层菜单也保留自身）
    expect(flat[0].meta?.menuPath).toEqual(["系统", "用户管理"]);
    expect(flat[1].meta?.menuPath).toEqual(["系统", "角色管理"]);
    expect(flat[2].meta?.menuPath).toEqual(["首页"]);
  });

  it("多级菜单的 menuPath 逐级累积，formatMenuPath 拼接完整路径", () => {
    const tree = [
      menu("/system", "系统管理", "ep/setting", [
        menu("/system/dev", "开发工具", "ep/tool", [
          menu("/system/module/index", "模块管理")
        ])
      ])
    ];
    const flat = flatMenuTree(tree);
    expect(flat[0].meta?.menuPath).toEqual([
      "系统管理",
      "开发工具",
      "模块管理"
    ]);
    // 叶子仍继承直接父级图标（既有行为）
    expect(flat[0].meta?.icon).toBe("ep/tool");
    expect(formatMenuPath(flat[0])).toBe("系统管理 / 开发工具 / 模块管理");
    expect(formatMenuPath({ meta: {} })).toBe("");
  });

  it("旧历史条目按 path 反查补齐完整路径，已带路径或菜单不存在的条目保持原样", () => {
    const menus = [
      menu("/system", "系统管理", "ep/setting", [
        menu("/system/module/index", "模块管理")
      ])
    ];
    const legacy = {
      path: "/system/module/index",
      type: "history" as const,
      meta: { title: "模块管理" }
    };
    const withPath = {
      path: "/other",
      type: "history" as const,
      meta: { title: "其他", menuPath: ["旧路径", "其他"] }
    };
    const unknown = {
      path: "/deleted",
      type: "history" as const,
      meta: { title: "已删除" }
    };

    const merged = mergeMenuPath([legacy, withPath, unknown], menus);

    expect(merged[0].meta.menuPath).toEqual(["系统管理", "模块管理"]);
    expect(merged[1].meta.menuPath).toEqual(["旧路径", "其他"]);
    expect(merged[2].meta.menuPath).toBeUndefined();
    expect(legacy.meta).not.toHaveProperty("menuPath");
  });

  it("标题子串命中：大小写与两端空白不敏感", () => {
    const item = menu("/system/user", "User Manage");
    expect(matchMenuKeyword(item, "user", "en")).toBe(true);
    expect(matchMenuKeyword(item, "  MANAGE ", "en")).toBe(true);
    expect(matchMenuKeyword(item, "role", "en")).toBe(false);
  });

  it("空关键词不算命中（避免无输入时全量结果）", () => {
    const item = menu("/system/user", "用户管理");
    expect(matchMenuKeyword(item, "", "zh")).toBe(false);
    expect(matchMenuKeyword(item, "   ", "zh")).toBe(false);
  });

  it("中文语言下拼音（全拼 / 首字母）兜底，非中文语言不启用", () => {
    const item = menu("/system/user", "用户管理");
    expect(matchMenuKeyword(item, "yonghu", "zh")).toBe(true);
    expect(matchMenuKeyword(item, "yhgl", "zh")).toBe(true);
    expect(matchMenuKeyword(item, "yonghu", "en")).toBe(false);
  });
});
