import { shallowRef, triggerRef } from "vue";
import type {
  ExtensionDefinition,
  ExtensionPageComponent,
  ShellSlotContribution
} from "./extension";

export type { ExtensionPageComponent } from "./extension";

/**
 * 扩展定义注册表（轻量内部模块，不依赖组件层）。
 *
 * 独立于 `extension.ts`：后者为应用 `inputRenderers` 静态导入
 * `@/components/RePlusPage` 桶（重依赖、按需加载），宿主壳层组件若直接导入
 * 它会把 RePlusPage 拖进首屏闭包。这里只保留注册表存储与查询，并以
 * `shallowRef` 包裹 Map——查询在 computed 中读取 `.value` 即建立响应式依赖，
 * 注册 / 重置后经 `triggerRef` 通知已挂载的 `ExtensionSlot` 重渲染。
 */
const registry = shallowRef(new Map<string, ExtensionDefinition>());

/** 是否已存在同 id 扩展（注册前重复检查） */
export function hasRegisteredExtension(id: string): boolean {
  return registry.value.has(id);
}

/** 写入已校验的扩展定义并通知订阅方（本函数不做校验） */
export function setRegisteredExtension(def: ExtensionDefinition): void {
  registry.value.set(def.id, def);
  triggerRef(registry);
}

export function getRegisteredExtension(
  id: string
): ExtensionDefinition | undefined {
  return registry.value.get(id);
}

/** 已注册扩展的副本数组（保持注册顺序，调用方增删不影响注册表） */
export function listRegisteredExtensions(): ExtensionDefinition[] {
  return Array.from(registry.value.values());
}

/**
 * 某槽位的全部贡献：按 `order` 升序（缺省 0），同 order 保持注册顺序；
 * 返回副本数组与副本条目，未注册返回空数组。
 */
export function getShellSlotContributions(
  slot: string
): ShellSlotContribution[] {
  const rows: ShellSlotContribution[] = [];
  for (const def of registry.value.values()) {
    for (const contribution of def.contributions?.shellSlots ?? []) {
      if (contribution.slot === slot) rows.push(contribution);
    }
  }
  return rows
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) => (a.item.order ?? 0) - (b.item.order ?? 0) || a.index - b.index
    )
    .map(({ item }) => ({ ...item }));
}

/**
 * 页面 key 归一化：去 `@/` 与前导 `/`、去 `src/` 前缀、去 `.vue` / `.tsx` 等后缀、
 * 去尾部 `/index`，使 `extensions/acme/index`、`/src/extensions/acme/index.vue`
 * 与 `extensions/acme` 视为同一页面。
 */
function normalizePageKey(raw: string): string {
  return raw
    .trim()
    .replace(/^@\//, "")
    .replace(/^\/+/, "")
    .replace(/^src\//, "")
    .replace(/\.(vue|tsx|ts|jsx|js)$/, "")
    .replace(/\/index$/, "");
}

/**
 * 查询已注册扩展的页面贡献：先精确匹配 `component` 原值，再按归一化 key 匹配
 * （遍历注册顺序，先注册先命中）。未命中返回 undefined。
 */
export function getRegisteredPage(
  component: string
): ExtensionPageComponent | undefined {
  if (typeof component !== "string" || component.trim() === "") {
    return undefined;
  }
  for (const def of registry.value.values()) {
    const pages = def.pages;
    if (pages && Object.hasOwn(pages, component)) return pages[component];
  }
  const normalized = normalizePageKey(component);
  if (!normalized) return undefined;
  for (const def of registry.value.values()) {
    const pages = def.pages;
    if (!pages) continue;
    for (const key of Object.keys(pages)) {
      if (normalizePageKey(key) === normalized) return pages[key];
    }
  }
  return undefined;
}

/**
 * 从注册表移除指定扩展并通知订阅方（不存在则无操作）。
 * 返回是否实际移除了条目，供加载器区分「已卸载」与「本来就不存在」。
 */
export function deleteRegisteredExtension(id: string): boolean {
  if (!registry.value.has(id)) return false;
  registry.value.delete(id);
  triggerRef(registry);
  return true;
}

/** 清空扩展注册表并通知订阅方（测试 / 热重载用） */
export function clearRegisteredExtensions(): void {
  registry.value.clear();
  triggerRef(registry);
}
