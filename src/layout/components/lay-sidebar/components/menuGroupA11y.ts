/**
 * 侧栏分组菜单的 ARIA 结构收口。
 *
 * Element Plus 的 `el-menu-item-group` 渲染为
 * `<li class="el-menu-item-group"><div class="el-menu-item-group__title">…</div><ul>…</ul></li>`。
 * 当它作为子菜单 `ul[role=menu]` 的直接子项时，三处结构性违规同时成立：
 * - `li.el-menu-item-group` 不是 menuitem → `aria-required-children`（critical）；
 * - 组内 `ul` 无角色，其中的 `a[role=menuitem]` 找不到合法的 menu 父级 →
 *   `aria-required-parent`（critical）；
 * - `ul` / `li` 在带 role 的菜单树里不再具备列表语义 → `list` / `listitem`（serious）。
 *
 * 这里**只补 ARIA 属性，不改类名与 DOM 结构**（视觉与折叠行为零变化）：
 * - 分组容器 `li` → `role="none"`：从无障碍树移除，其子项提升到 menu 下；
 * - 组标题 `div` → `role="presentation"`：标题文本仍可被读屏朗读，但不参与 menu 子项校验；
 * - 组内 `ul` → `role="group"`：menu 的合法子级，group 内可容纳 `menuitem`。
 *
 * 幂等：属性已正确时不重写（`onUpdated` 会被频繁调用）。
 */
export function applyMenuGroupA11y(root?: HTMLElement | null) {
  if (!root) return;
  const setRole = (element: HTMLElement | undefined, role: string) => {
    if (element && element.getAttribute("role") !== role) {
      element.setAttribute("role", role);
    }
  };
  const children = Array.from(root.children) as HTMLElement[];
  setRole(root, "none");
  setRole(
    children.find(child =>
      child.classList.contains("el-menu-item-group__title")
    ),
    "presentation"
  );
  setRole(
    children.find(child => child.tagName === "UL"),
    "group"
  );
}
