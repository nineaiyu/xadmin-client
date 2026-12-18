/**
 * 插件前端稳定导入面（插件 SDK 门面）。
 *
 * 二开 / 插件页面（`src/extensions/<module>/`）**优先从 `@xadmin-io/sdk` 导入**
 * （兼容别名 `@/sdk/plugin`，两者指向同一门面文件与同一模块实例），
 * 不要直接依赖组件与接口层的内部实现路径——那些路径会随重构移动（`RePlusPage`
 * 内部已多次按域拆分），而这里给出的名字不会移动。
 *
 * 稳定性契约：
 *
 * 1. **稳定面，只增不删**：新能力以「新增导出名」的方式进入；确需废弃时先在
 *    本注释标注原因，保留至少两个小版本的过渡期后再移除；
 * 2. **只做再导出，不复制实现**：每个名字都是 `export ... from` 同源转发，
 *    与源模块是同一引用（`is` 判定成立，组件 / 类型 / 函数补丁都不会错位）；
 * 3. 类型一律 `export type`，不引入运行时代码。
 *
 * 尚未收敛的边界（插件仍可直接引用，但属实现路径）：`RePlusPage/src/utils/*`
 * 渲染器注册表、`@/api/<域>/*` 具体接口模块、`@/utils/*` 工具函数（数据字典模块
 * 的常用读取能力已收敛到本门面，优先从这里导入）。
 */

// 列表页（元数据驱动）：组件 + 页面装配函数
export { RePlusPage, defineListPage } from "@/components/RePlusPage";
export type {
  DefineListPageOptions,
  DefineListPageResult,
  PageColumn,
  RePlusPageProps
} from "@/components/RePlusPage";

// 只读表格（DataTable 为默认导出，此处统一成命名导出）
export { default as DataTable } from "@/components/DataTable";

// 通用四态容器（loading / empty / denied / error / ready）
export { ReStateContainer } from "@/components/ReStateContainer";

// 宿主扩展槽位：渲染某槽位已注册扩展的 shellSlots 贡献（空贡献无 DOM）
export { ExtensionSlot } from "@/components/ExtensionSlot";
export type { ExtensionSlotProps } from "@/components/ExtensionSlot";

// 页面权限位：按当前组件实例推导 `<动作>:<组件名>` 权限码
export { usePageAuth } from "@/router/utils";
export type { Auths } from "@/router/utils";

// 宿主国际化翻译（runtime 扩展组件读取扩展词条，与宿主共用同一 i18n 实例）
export { transformI18n } from "@/plugins/i18n";

// 数据字典读取：进程内 TTL 缓存 + 失败降级
export {
  clearDictCache,
  getDictItem,
  getDictItems,
  useDict
} from "@/utils/dict";
export type { DictItem, DictTypeItem } from "@/utils/dict";

// 弹层：命令式 API（ReDialog / ReDrawer 同一内核）
export { addDialog } from "@/components/ReDialog";
export type { DialogOptions } from "@/components/ReDialog";
export { addDrawer } from "@/components/ReDrawer";
export type { DrawerOptions } from "@/components/ReDrawer";

// 接口层基座：插件自有资源继承 BaseApi 即拿到 CRUD 与元数据方法
export { BaseApi, listRows } from "@/api/base";

// 统一响应信封与列表契约类型（后端 docs/schema 的镜像）
export { SUCCESS_CODE, isSuccess } from "@/api/types";
export type {
  BaseResult,
  DetailResult,
  Envelope,
  ListResult,
  SearchColumnsItem,
  SearchColumnsResult,
  SearchFieldsItem,
  SearchFieldsResult
} from "@/api/types";

// 扩展贡献运行时：define / register / unregister 扩展定义、查询贡献与测试重置
export {
  PLUGIN_SDK_VERSION,
  defineExtension,
  getExtension,
  getShellSlotContributions,
  listExtensions,
  registerExtension,
  resetExtensions,
  unregisterExtension
} from "./extension";
export type {
  ExtensionContributions,
  ExtensionDefinition,
  ExtensionPageComponent,
  ExtensionPages,
  InputRendererContribution,
  ShellSlotContribution
} from "./extension";

// 动态扩展点：定义 / 注册 / 注销、贡献查询、版本兼容适配与隔离调用
export {
  defineExtensionPoint,
  getExtensionPointContributions,
  invokeExtensionPoint,
  registerExtensionPoint,
  unregisterExtensionPoint
} from "./extension";
export type {
  ExtensionPointAdapter,
  ExtensionPointAdapterContext,
  ExtensionPointContribution,
  ExtensionPointDefinition,
  ExtensionPointHandler,
  ExtensionPointInvokeError,
  ExtensionPointInvokeResult,
  ExtensionPointInvokeSuccess,
  ResolvedExtensionPointContribution
} from "./extension";

// runtime 扩展包加载器：清单校验、加载 / 热重载 / 卸载 / 查询、操作代次取消与宿主版本兼容
// resetRuntimeExtensions 为管理 / 测试辅助导出（清空已加载扩展并取消全部在途 / 排队操作）
export {
  getLoadedRuntimeExtension,
  isRuntimeExtensionLoaded,
  listLoadedRuntimeExtensions,
  listRuntimeExtensions,
  loadRuntimeExtension,
  parseRuntimeExtensionManifest,
  reloadRuntimeExtension,
  resetRuntimeExtensions,
  unloadRuntimeExtension
} from "./runtime";
export type {
  LoadedRuntimeExtension,
  RuntimeExtensionLoadOptions,
  RuntimeExtensionLoadResult,
  RuntimeExtensionManifest,
  RuntimeExtensionReloadOptions,
  RuntimeExtensionSignature
} from "./runtime";
