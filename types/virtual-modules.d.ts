// 模块裁剪虚拟模块类型声明（由 build/modulePrune.ts 生成实现）

declare module "virtual:xadmin-module-view-loaders" {
  /** 视图懒加载映射：键为 /src/views/... 或 /src/extensions/... 文件路径 */
  const viewLoaders: Record<string, () => Promise<unknown>>;
  /** 菜单组件清单键（仅 .vue 文件，与 viewLoaders 同口径） */
  export const menuViewKeys: string[];
  export { viewLoaders };
  export default viewLoaders;
}

declare module "virtual:xadmin-module-route-declarations" {
  /** 全屏页路由声明（eager 模块命名空间）：键为 /src/.../routes.ts */
  const routeDeclarations: Record<
    string,
    { default: RouteConfigsTable | RouteConfigsTable[] }
  >;
  export { routeDeclarations };
  export default routeDeclarations;
}

declare module "virtual:xadmin-module-locales" {
  /** 语言包加载器（zh-CN / en 成对） */
  export interface LocaleAssetLoader {
    zh: () => Promise<{ default?: Record<string, unknown> }>;
    en: () => Promise<{ default?: Record<string, unknown> }>;
  }
  /** 模块 id → 语言包懒加载映射（仅包含当前启用模块） */
  export const moduleLocaleLoaders: Record<string, LocaleAssetLoader>;
  /** 当前启用且带语言包的模块 id 列表 */
  export const moduleLocaleIds: string[];
  /** 扩展 id → 语言包懒加载映射（按扩展懒加载） */
  export const extensionLocaleLoaders: Record<string, LocaleAssetLoader>;
  /** 扩展 id → 顶层命名空间清单（启动期冲突占位） */
  export const extensionLocaleNamespaces: Record<string, string[]>;
  /** 带语言包的源码扩展 id 列表 */
  export const extensionLocaleIds: string[];
  export default moduleLocaleLoaders;
}
