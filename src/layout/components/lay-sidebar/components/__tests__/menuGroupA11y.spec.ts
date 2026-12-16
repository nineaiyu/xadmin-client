import { describe, expect, it } from "vitest";

import { applyMenuGroupA11y } from "../menuGroupA11y";

/** Element Plus el-menu-item-group 的真实渲染结构（li + 标题 div + 子项 ul） */
function buildGroup() {
  const group = document.createElement("li");
  group.className = "el-menu-item-group sidebar-menu-group";
  const title = document.createElement("div");
  title.className = "el-menu-item-group__title";
  const list = document.createElement("ul");
  const link = document.createElement("a");
  link.setAttribute("role", "menuitem");
  list.append(link);
  group.append(title, list);
  document.body.append(group);
  return { group, title, list };
}

describe("applyMenuGroupA11y", () => {
  it("分组容器 none / 标题 presentation / 组内 ul group", () => {
    const { group, title, list } = buildGroup();
    applyMenuGroupA11y(group);
    expect(group.getAttribute("role")).toBe("none");
    expect(title.getAttribute("role")).toBe("presentation");
    expect(list.getAttribute("role")).toBe("group");
    // 只补 ARIA，不改结构：子项仍是 a[role=menuitem]，group 下即为合法父级
    expect(list.firstElementChild?.getAttribute("role")).toBe("menuitem");
  });

  it("幂等：重复调用不改变结果", () => {
    const { group, title, list } = buildGroup();
    applyMenuGroupA11y(group);
    applyMenuGroupA11y(group);
    expect(group.getAttribute("role")).toBe("none");
    expect(title.getAttribute("role")).toBe("presentation");
    expect(list.getAttribute("role")).toBe("group");
  });

  it("空根节点安全返回", () => {
    expect(() => applyMenuGroupA11y(null)).not.toThrow();
    expect(() => applyMenuGroupA11y(undefined)).not.toThrow();
  });
});
