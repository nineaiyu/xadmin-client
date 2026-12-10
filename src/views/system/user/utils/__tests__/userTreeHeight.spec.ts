import { describe, expect, it } from "vitest";

import {
  COMPACT_SCROLL_HEIGHT,
  DESKTOP_SCROLL_HEIGHT
} from "../userTreeHeight";

/**
 * UserTree 高度口径守护：三处高度曾以裸字符串散落模板，收敛到
 * utils/userTreeHeight.ts 后在此钉住口径——任何调整都必须显式改这里，
 * 并同步目检「用户管理」桌面/移动端两形态（移动端守护另见 mobile.e2e）。
 */
describe("userTreeHeight 高度口径", () => {
  it("桌面滚动区按容器百分比让位（容器高度由分栏同步给定）", () => {
    // 视口 min-height 口径已废弃：它会无视父容器把树卡片撑出分栏，
    // 与右栏表格卡的底边错开；现在树卡片完全复刻右栏页面根的盒子。
    expect(DESKTOP_SCROLL_HEIGHT).toContain("100%");
    expect(DESKTOP_SCROLL_HEIGHT).toContain("108px");
    expect(DESKTOP_SCROLL_HEIGHT).not.toContain("vh");
  });

  it("移动端堆叠形态仍按视口限高且 vh/dvh 双写", () => {
    expect(COMPACT_SCROLL_HEIGHT).toContain("260px");
    expect(COMPACT_SCROLL_HEIGHT).toContain("32vh");
    expect(COMPACT_SCROLL_HEIGHT).toContain("32dvh");
    // 同一属性名成对出现（CSS 级联取后者）
    expect(COMPACT_SCROLL_HEIGHT).toMatch(
      /height: [^;]*\d+vh[^;]*;[^;]*height: [^;]*\d+dvh/
    );
  });
});
