import { ensureExtensionLocale } from "@/plugins/i18n";

type RouteRecordLike = {
  component?: unknown;
  children?: unknown;
  [key: string]: unknown;
};

function wrapExtensionRouteRecord(
  record: RouteRecordLike,
  extensionId: string
): RouteRecordLike {
  const wrapped: RouteRecordLike = { ...record };
  if (typeof record.component === "function") {
    const loader = record.component as () => unknown;
    wrapped.component = async () => {
      await ensureExtensionLocale(extensionId);
      return loader();
    };
  }
  if (Array.isArray(record.children)) {
    wrapped.children = record.children.map(child =>
      child && typeof child === "object"
        ? wrapExtensionRouteRecord(child as RouteRecordLike, extensionId)
        : child
    );
  }
  return wrapped;
}

/**
 * 包装扩展自带的全屏路由声明：组件懒加载前先确保该扩展词条就绪，
 * 避免扩展页面首帧显示原始 key（与动态路由 viewLoaders 的包装口径一致）。
 * 返回值保持路由声明模块的 `{ default: routes }` 命名空间形态（装配方读取 `.default`）。
 */
export function wrapExtensionRouteDeclarations<T extends { default?: unknown }>(
  routesModule: T,
  extensionId: string
): T {
  const raw = routesModule?.default;
  let wrapped: unknown = raw;
  if (Array.isArray(raw)) {
    wrapped = raw.map(item =>
      item && typeof item === "object"
        ? wrapExtensionRouteRecord(item as RouteRecordLike, extensionId)
        : item
    );
  } else if (raw && typeof raw === "object") {
    wrapped = wrapExtensionRouteRecord(raw as RouteRecordLike, extensionId);
  }
  return { ...routesModule, default: wrapped };
}
