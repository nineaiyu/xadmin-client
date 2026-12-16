import { describe, expect, it } from "vitest";
import { syncTreeCheckboxA11y } from "../utils/treeCheckboxA11y";

/** el-tree 节点结构（内容行在前、子节点容器在后，勾选框在内容行内） */
const node = (title: string, child?: string): string => `
  <div class="el-tree-node">
    <div class="el-tree-node__content">
      <label class="el-checkbox">
        <span class="el-checkbox__input">
          <input class="el-checkbox__original" type="checkbox" tabindex="-1" />
        </span>
      </label>
      <span class="permission-node">
        <span class="permission-node__title">${title}</span>
      </span>
    </div>
    ${child ? `<div class="el-tree-node__children">${node(child)}</div>` : ""}
  </div>
`;

describe("授权树勾选框的可访问名", () => {
  it("按节点标题（含子节点）写入 aria-label", () => {
    const root = document.createElement("div");
    root.innerHTML = node("系统管理", "用户管理");

    expect(syncTreeCheckboxA11y(root)).toBe(2);
    const inputs = root.querySelectorAll<HTMLInputElement>(
      ".el-checkbox__original"
    );
    expect(inputs[0].getAttribute("aria-label")).toBe("系统管理");
    expect(inputs[1].getAttribute("aria-label")).toBe("用户管理");
  });

  it("幂等：重复调用不重复写入、不产生空名", () => {
    const root = document.createElement("div");
    root.innerHTML = node("系统管理");

    syncTreeCheckboxA11y(root);
    syncTreeCheckboxA11y(root);

    const inputs = root.querySelectorAll<HTMLInputElement>(
      ".el-checkbox__original"
    );
    expect(inputs).toHaveLength(1);
    expect(inputs[0].getAttribute("aria-label")).toBe("系统管理");
  });

  it("容器为空或未挂载时安全返回 0", () => {
    expect(syncTreeCheckboxA11y(null)).toBe(0);
    expect(syncTreeCheckboxA11y(document.createElement("div"))).toBe(0);
  });
});
