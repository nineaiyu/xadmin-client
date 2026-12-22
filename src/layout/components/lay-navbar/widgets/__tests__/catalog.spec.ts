import { describe, expect, it } from "vitest";

import {
  applyMobileNavbarLayout,
  DEFAULT_NAVBAR_ORDER,
  NAVBAR_MORE_KEYS,
  findNavbarWidget,
  resolveNavbarLayout
} from "../catalog";

/**
 * 顶栏组件编排纯函数：顺序（navbarOrder）/ 位置（widgetPositions）的组合口径——
 * 面板拖拽与「更多」下拉都只写偏好，渲染结果完全由本函数决定。
 */
describe("resolveNavbarLayout：顶栏组件编排", () => {
  it("默认配置：按默认落位渲染，默认隐藏组件不出现在任何一组", () => {
    const layout = resolveNavbarLayout(undefined);
    expect(layout.more).toEqual([]);
    expect(layout.userDropdown).toEqual([]);
    expect(layout.header.map(entry => entry.item.key)).toEqual(
      DEFAULT_NAVBAR_ORDER.filter(
        key => findNavbarWidget(key)?.defaultPosition === "header"
      )
    );
    const allKeys = layout.header.map(entry => entry.item.key);
    expect(allKeys).not.toContain("sidebarToggle");
    expect(allKeys).not.toContain("themeToggle");
    expect(allKeys).not.toContain("timezone");
    // 序号与渲染序一致（flex order 直接用该值）
    layout.header.forEach((entry, index) => expect(entry.order).toBe(index));
  });

  it("navbarOrder 决定顺序，未知键忽略、未登记的组件按内置顺序补在末尾", () => {
    const layout = resolveNavbarLayout({
      navbarOrder: ["notice", "unknown-key", "refresh"]
    });
    const keys = layout.header.map(entry => entry.item.key);
    expect(keys.slice(0, 2)).toEqual(["notice", "refresh"]);
    expect(keys).not.toContain("unknown-key");
    expect(keys).toHaveLength(
      DEFAULT_NAVBAR_ORDER.filter(
        key => findNavbarWidget(key)?.defaultPosition === "header"
      ).length
    );
  });

  it("widgetPositions 收更多：只收动作类组件，弹层类组件保持顶栏", () => {
    const layout = resolveNavbarLayout({
      widgetPositions: {
        refresh: "more",
        search: "more",
        lock: "more",
        sidebarToggle: "more"
      }
    });
    const moreKeys = layout.more.map(entry => entry.item.key);
    expect(moreKeys).toEqual(["sidebarToggle", "refresh", "lock"]);
    expect(moreKeys.every(key => NAVBAR_MORE_KEYS.includes(key))).toBe(true);
    expect(layout.header.map(entry => entry.item.key)).toContain("search");
  });

  it("widgetPositions 决定落位：头像下拉 / 不显示 / 顶栏", () => {
    const layout = resolveNavbarLayout({
      widgetPositions: {
        lock: "user-dropdown",
        themeToggle: "header",
        refresh: "none",
        timezone: "none"
      }
    });
    expect(layout.userDropdown.map(entry => entry.item.key)).toEqual(["lock"]);
    const headerKeys = layout.header.map(entry => entry.item.key);
    expect(headerKeys).toContain("themeToggle");
    expect(headerKeys).not.toContain("refresh");
    expect(layout.more).toEqual([]);
  });

  it("显式落位优先于默认落位（默认隐藏组件可登记为顶栏 / 头像下拉）", () => {
    const layout = resolveNavbarLayout({
      widgetPositions: { themeToggle: "user-dropdown", sidebarToggle: "header" }
    });
    expect(layout.userDropdown.map(entry => entry.item.key)).toEqual([
      "themeToggle"
    ]);
    expect(layout.header.map(entry => entry.item.key)).toContain(
      "sidebarToggle"
    );
  });

  it("弹层类组件（more=false）登记为 more 时按顶栏处理", () => {
    const layout = resolveNavbarLayout({
      widgetPositions: { search: "more" }
    });
    expect(layout.more).toEqual([]);
    expect(layout.header.map(entry => entry.item.key)).toContain("search");
  });
});

describe("applyMobileNavbarLayout：移动端顶栏收敛", () => {
  it("默认编排收敛为 search/notice 直挂，refresh/lock 收进「更多」", () => {
    const layout = applyMobileNavbarLayout(resolveNavbarLayout(undefined));
    expect(layout.header.map(entry => entry.item.key)).toEqual([
      "search",
      "notice"
    ]);
    expect(layout.more.map(entry => entry.item.key)).toEqual([
      "refresh",
      "lock"
    ]);
  });

  it("弹层类 language/fullscreen 在移动端不渲染（不可收下拉）", () => {
    const layout = applyMobileNavbarLayout(resolveNavbarLayout(undefined));
    const all = [...layout.header, ...layout.more, ...layout.userDropdown];
    expect(all.map(entry => entry.item.key)).not.toContain("language");
    expect(all.map(entry => entry.item.key)).not.toContain("fullscreen");
  });

  it("偏好已收「更多」的动作组件与直挂动作合并且顺序稳定", () => {
    const layout = applyMobileNavbarLayout(
      resolveNavbarLayout({
        widgetPositions: { themeToggle: "more" }
      })
    );
    expect(layout.more.map(entry => entry.item.key)).toEqual([
      "refresh",
      "lock",
      "themeToggle"
    ]);
  });

  it("user-dropdown 落位与序号连续性不受收敛影响", () => {
    const layout = applyMobileNavbarLayout(
      resolveNavbarLayout({
        widgetPositions: { lock: "user-dropdown" }
      })
    );
    expect(layout.userDropdown.map(entry => entry.item.key)).toEqual(["lock"]);
    const orders = [...layout.header, ...layout.more].map(e => e.order);
    expect(new Set(orders).size).toBe(orders.length);
    const headerOrders = layout.header.map(e => e.order);
    const moreOrders = layout.more.map(e => e.order);
    expect(headerOrders).toEqual([...headerOrders].sort((a, b) => a - b));
    expect(moreOrders).toEqual([...moreOrders].sort((a, b) => a - b));
  });
});
