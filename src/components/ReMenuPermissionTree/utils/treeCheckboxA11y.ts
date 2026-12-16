/**
 * 授权树节点勾选框的可访问名（读屏，单源）。
 *
 * 背景：EP `el-tree` 的节点勾选框由框架内部渲染，官方没有给它可访问名的入口，
 * 节点标题又渲染在旁边的自定义标签里（`.permission-node__title`），二者无从属关系；
 * 读屏逐节点浏览时只能听到「复选框」，无法获知勾的是哪个目录/菜单/权限点。
 * 这里在渲染后把节点标题写进勾选框内层 `input.el-checkbox__original` 的
 * `aria-label`（只加无障碍属性，不改视觉、不改勾选逻辑）。
 *
 * 幂等：同名直接跳过，因此可以在每次 DOM 变化后重复调用。
 */

/** 节点标题所在的节点（`PermissionNodeLabel` 渲染，搜索高亮时内含 `<mark>` 片段） */
const TITLE_SELECTOR = ".permission-node__title";

/** 节点自身的内容行（先于子节点容器出现，document 顺序取到的就是本节点的勾选框） */
const CHECKBOX_SELECTOR = ".el-checkbox__original";

/** 同步一棵授权树的节点勾选框名称；返回被写入名称的勾选框数量（便于测试断言） */
export function syncTreeCheckboxA11y(
  root: HTMLElement | null | undefined
): number {
  if (!root) return 0;
  let synced = 0;
  root.querySelectorAll<HTMLElement>(".el-tree-node").forEach(node => {
    const input = node.querySelector<HTMLInputElement>(CHECKBOX_SELECTOR);
    const title = node.querySelector<HTMLElement>(TITLE_SELECTOR)?.textContent;
    if (!input || !title) return;
    const label = title.trim();
    if (!label) return;
    if (input.getAttribute("aria-label") !== label) {
      input.setAttribute("aria-label", label);
    }
    synced += 1;
  });
  return synced;
}
