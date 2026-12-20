/**
 * SDK 宿主耦合内部桥接（`src/sdk/plugin/**` 对宿主 `@/...` 的唯一导入点）。
 *
 * `src/sdk/plugin` 其余生产模块（含 type-only 导入）一律从本模块取宿主能力，
 * 不在各自文件直接导入宿主内部实现路径；本模块只做同源再导出、不复制实现，
 * 因此门面与宿主源模块仍是同一对象引用（`is` 判定成立）。
 *
 * 宿主耦合收敛到本单点后，默认 npm 入口（`dist/`）仍按 `@/...` 外置、只在宿主仓内
 * 可用；`./bundle` 自包含入口由打包器沿本模块把宿主实现内联。让默认入口自包含的
 * 打包器重构仍需单独改造，本模块是其唯一切面。
 */

export {
  RePlusPage,
  defineListPage,
  registerDetailRenderer,
  registerFormRenderer,
  registerSearchRenderer,
  unregisterRenderersByOwner
} from "@/components/RePlusPage";
export type {
  DefineListPageOptions,
  DefineListPageResult,
  PageColumn,
  PlusColumnHandler,
  RePlusPageProps
} from "@/components/RePlusPage";

// 只读表格（DataTable 为默认导出，此处统一成命名导出）
export { default as DataTable } from "@/components/DataTable";

// 通用四态容器与宿主扩展槽位
export { ReStateContainer } from "@/components/ReStateContainer";
export { ExtensionSlot } from "@/components/ExtensionSlot";
export type { ExtensionSlotProps } from "@/components/ExtensionSlot";

// 页面权限位：按当前组件实例推导 `<动作>:<组件名>` 权限码
export { usePageAuth } from "@/router/utils";
export type { Auths } from "@/router/utils";

// 宿主国际化翻译与 runtime 扩展词条注册 / 清理
export {
  replaceRuntimeExtensionLocales,
  transformI18n,
  unregisterRuntimeExtensionLocales
} from "@/plugins/i18n";
export { prepareRuntimeExtensionLocales } from "@/plugins/runtimeExtensionLocales";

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

// 接口层基座与统一响应信封
export { BaseApi, listRows } from "@/api/base";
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
