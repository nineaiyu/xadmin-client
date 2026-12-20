#!/usr/bin/env node
// `@xadmin-io/sdk` 自包含类型声明生成与校验（由 `build-sdk-bundle.mjs` 调用）。
//
// 目标：产出的 `index.d.ts` 不依赖宿主源码路径与宿主内部别名，可被独立消费者
// TypeScript 项目直接解析（仅需共享运行时 `vue` 的类型）。
//
// 精度边界：
// - 插件 SDK 自身 API（扩展定义 / 扩展点 / runtime 扩展加载器 / 数据字典 /
//   响应信封 / 权限位 / 列表页装配等）按宿主源码精确声明；
// - 宿主组件（RePlusPage / DataTable / ReStateContainer / ExtensionSlot）声明为
//   Vue 的 Component，宿主复杂 props 按简化形态声明（保留常用字段与开放索引
//   签名），不保证与宿主内部类型逐字段一致；
// - 仅依赖共享运行时 `vue` 的类型（peerDependency，消费者需可解析 vue 类型）。
import ts from "typescript";

/** 声明中允许出现的模块说明符（共享运行时类型） */
const ALLOWED_TYPE_IMPORTS = new Set(["vue"]);
/** 声明中禁止出现的宿主路径残留特征 */
const FORBIDDEN_SNIPPETS = ["@/", "@build/", "../../../src", "node_modules/"];
/** 必须出现在声明导出面中的关键符号 */
export const REQUIRED_DECLARATION_SYMBOLS = Object.freeze([
  "defineExtension",
  "registerExtension",
  "unregisterExtension",
  "ExtensionDefinition",
  "ExtensionContributions",
  "ExtensionPages",
  "ExtensionPageComponent",
  "ExtensionPointDefinition",
  "defineExtensionPoint",
  "registerExtensionPoint",
  "invokeExtensionPoint",
  "getExtensionPointContributions",
  "unregisterExtensionPoint",
  "loadRuntimeExtension",
  "reloadRuntimeExtension",
  "unloadRuntimeExtension",
  "listLoadedRuntimeExtensions",
  "getLoadedRuntimeExtension",
  "isRuntimeExtensionLoaded",
  "resetRuntimeExtensions",
  "parseRuntimeExtensionManifest",
  "RuntimeExtensionError",
  "RuntimeExtensionManifest",
  "RuntimeExtensionLoadOptions",
  "RuntimeExtensionLoadResult",
  "LoadedRuntimeExtension",
  "PLUGIN_SDK_VERSION",
  "transformI18n",
  "RePlusPage",
  "DataTable",
  "addDialog",
  "addDrawer",
  "BaseApi",
  "usePageAuth",
  "useDict"
]);

const HEADER = `// @xadmin-io/sdk 自包含类型声明（由 xadmin-client/scripts/build-sdk-bundle.mjs 生成，请勿手工编辑）。
//
// 精度边界：
// 1. 插件 SDK 自身 API（扩展定义 / 扩展点 / runtime 扩展加载器 / 字典 / 响应信封 /
//    权限位 / 列表页装配等）按宿主源码精确声明；
// 2. 宿主组件（RePlusPage / DataTable / ReStateContainer / ExtensionSlot）声明为
//    Vue 的 Component，宿主复杂 props 按简化形态声明（保留常用字段与开放索引签名），
//    不保证与宿主内部类型逐字段一致；
// 3. 仅依赖共享运行时 vue 的类型（peerDependency，消费者需可解析 vue 类型与 DOM lib）。
import type { Component, Ref, VNode } from "vue";`;

const PLUGIN_EXTENSION_TYPES = `/** 插件前端 SDK 协议版本（与后端 PLUGIN_SDK_VERSION 对齐） */
export declare const PLUGIN_SDK_VERSION: "1";

/** 列表页列渲染处理器（宿主复杂类型，此处按简化形态声明） */
type PlusColumnHandler = (column: PageColumn, context: unknown) => void;

/** 元数据 input_type 渲染器贡献：可分别覆盖搜索 / 表单 / 详情三个面 */
export interface InputRendererContribution {
  inputType: string;
  search?: PlusColumnHandler;
  form?: PlusColumnHandler;
  detail?: PlusColumnHandler;
}

/** 宿主壳层插槽贡献：由宿主 ExtensionSlot 按槽位名渲染（如 navbar-actions） */
export interface ShellSlotContribution {
  slot: string;
  component: Component;
  order?: number;
}

export interface ExtensionContributions {
  inputRenderers?: readonly InputRendererContribution[];
  shellSlots?: readonly ShellSlotContribution[];
  extensionPoints?: Readonly<
    Record<string, readonly ExtensionPointContribution[]>
  >;
}

/** 页面组件：同步组件（对象 / 函数组件）或异步加载器（返回组件或 { default } 模块） */
export type ExtensionPageComponent =
  | Component
  | (() => Promise<Component | { default: Component }>);

/** 页面贡献：key 为宿主菜单 component 使用的组件路径片段，value 为页面组件或加载器 */
export type ExtensionPages = Readonly<Record<string, ExtensionPageComponent>>;

export interface ExtensionDefinition {
  id: string;
  name?: string;
  version?: string;
  contributions?: ExtensionContributions;
  /** runtime 扩展页面贡献：动态路由在静态页面未命中时按 component 片段回退查询 */
  pages?: ExtensionPages;
}

/** 校验并冻结扩展定义（纯函数，不写入注册表） */
export declare function defineExtension(
  def: ExtensionDefinition
): ExtensionDefinition;
/** 注册扩展（校验失败不留下半注册状态） */
export declare function registerExtension(def: ExtensionDefinition): void;
/** 从扩展注册表移除指定扩展（不存在则无操作） */
export declare function unregisterExtension(id: string): void;
export declare function getExtension(
  id: string
): ExtensionDefinition | undefined;
export declare function listExtensions(): ExtensionDefinition[];
/** 清空扩展注册表与扩展点定义（测试 / 热重载用） */
export declare function resetExtensions(): void;
/** 某槽位的全部生效贡献（按 order 升序） */
export declare function getShellSlotContributions(
  slot: string
): ShellSlotContribution[];`;

const EXTENSION_POINT_TYPES = `/** 扩展点处理函数（同步或异步；参数与返回值由扩展点调用方约定） */
export type ExtensionPointHandler = (...args: unknown[]) => unknown;

/** 扩展点贡献项：按 priority 降序执行 / 渲染，priority 缺省 0 */
export interface ExtensionPointContribution {
  id: string;
  handler?: ExtensionPointHandler;
  component?: Component;
  priority?: number;
  version?: string;
  apiVersion?: string;
}

/** 解析后的贡献项（附带所属扩展 id，便于错误定位与结果归属） */
export interface ResolvedExtensionPointContribution
  extends ExtensionPointContribution {
  extensionId: string;
}

export interface ExtensionPointAdapterContext {
  pointId: string;
  pointVersion: string;
  contributionVersion: string;
  extensionId: string;
}

/** 旧主版本贡献适配器：返回适配后的贡献项（可只返回差异字段），返回 null 表示跳过 */
export interface ExtensionPointAdapter {
  (
    contribution: ExtensionPointContribution,
    context: ExtensionPointAdapterContext
  ): Partial<ExtensionPointContribution> | null;
}

export interface ExtensionPointDefinition {
  id: string;
  version?: string;
  description?: string;
  adapter?: ExtensionPointAdapter;
}

/** 注册扩展点时可声明的归属 */
export interface ExtensionPointRegisterOptions {
  /**
   * 拥有该扩展点的扩展 id。声明后，runtime 扩展卸载 / 重载时由加载器清理它注册的
   * 扩展点定义；缺省表示宿主 / 静态注册，不随任何扩展清理。
   */
  owner?: string;
}

export interface ExtensionPointInvokeError {
  pointId: string;
  contributionId: string;
  extensionId: string;
  error: string;
}

export interface ExtensionPointInvokeSuccess<R = unknown> {
  contributionId: string;
  extensionId: string;
  value: R;
}

export interface ExtensionPointInvokeResult<R = unknown> {
  pointId: string;
  ok: boolean;
  results: Array<ExtensionPointInvokeSuccess<R>>;
  errors: ExtensionPointInvokeError[];
}

/** 校验并冻结扩展点定义（纯函数，不写入注册表） */
export declare function defineExtensionPoint(
  def: ExtensionPointDefinition
): ExtensionPointDefinition;
/** 注册扩展点（同 id 重复注册 fail-fast）；\`options.owner\` 记录归属，供扩展卸载 / 重载时清理 */
export declare function registerExtensionPoint(
  def: ExtensionPointDefinition,
  options?: ExtensionPointRegisterOptions
): void;
/** 注销扩展点（不存在则无操作，幂等） */
export declare function unregisterExtensionPoint(id: string): void;
/** 某扩展点的全部生效贡献（按 priority 降序、同优先级保持注册顺序） */
export declare function getExtensionPointContributions(
  pointId: string
): ResolvedExtensionPointContribution[];
/** 调用扩展点贡献：按优先级依次执行带 handler 的贡献（单贡献失败记入 errors） */
export declare function invokeExtensionPoint<R = unknown>(
  pointId: string,
  ...args: unknown[]
): Promise<ExtensionPointInvokeResult<R>>;`;

const RUNTIME_EXTENSION_TYPES = `/** runtime 扩展加载错误码（协议错误码 001~009） */
export type RuntimeExtensionErrorCode =
  | "XADM-EXT-001"
  | "XADM-EXT-002"
  | "XADM-EXT-003"
  | "XADM-EXT-004"
  | "XADM-EXT-005"
  | "XADM-EXT-006"
  | "XADM-EXT-007"
  | "XADM-EXT-008"
  | "XADM-EXT-009";

/** 加载器内部错误：携带协议错误码 */
export declare class RuntimeExtensionError extends Error {
  readonly code: RuntimeExtensionErrorCode;
  constructor(code: RuntimeExtensionErrorCode, message: string);
}

/** runtime 扩展清单签名（Ed25519；服务端信任策略为验签权威，前端仅做结构校验） */
export interface RuntimeExtensionSignature {
  algorithm: "ed25519";
  keyId: string;
  value: string;
}

/** runtime 扩展清单（对应 xadmin.extension.json） */
export interface RuntimeExtensionManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  host?: string;
  sdk?: string;
  entry: string;
  styles?: string[];
  locales?: Record<string, string>;
  files?: Record<string, string>;
  signature?: RuntimeExtensionSignature;
}

/** 加载器可注入选项（测试 / 宿主按需覆盖） */
export interface RuntimeExtensionLoadOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  loadModule?: (url: string) => Promise<{ default?: unknown }>;
  verifyChecksums?: boolean;
  injectStyle?: (url: string, id: string) => void;
  removeStyle?: (url: string, id: string) => void;
  hostVersion?: string;
  sdkVersion?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RuntimeExtensionLoadResult {
  ok: boolean;
  id: string;
  version: string;
  definition?: ExtensionDefinition;
  code?: string;
  error?: string;
  /** 操作因扩展在途卸载 / 重置而取消（此时 code 为 XADM-EXT-009） */
  cancelled?: boolean;
}

/** 已加载 runtime 扩展条目（按 id 索引，仅保留当前生效版本） */
export interface LoadedRuntimeExtension {
  id: string;
  version: string;
  manifest: RuntimeExtensionManifest;
  definition: ExtensionDefinition;
  styleUrls: string[];
}

/** 热重载选项：缺省从 \${baseUrl}/index.json 重新拉取目标扩展最新清单 */
export interface RuntimeExtensionReloadOptions
  extends RuntimeExtensionLoadOptions {
  manifest?: RuntimeExtensionManifest;
}

/** 解析并校验 runtime 扩展清单，返回深度冻结副本 */
export declare function parseRuntimeExtensionManifest(
  raw: unknown
): RuntimeExtensionManifest;
/** 加载 runtime 扩展（任一阶段失败返回 ok:false 且不留下半成品状态） */
export declare function loadRuntimeExtension(
  manifest: RuntimeExtensionManifest,
  options?: RuntimeExtensionLoadOptions
): Promise<RuntimeExtensionLoadResult>;
/** 热重载 runtime 扩展（新版本完整成功后才替换旧版本） */
export declare function reloadRuntimeExtension(
  id: string,
  options?: RuntimeExtensionReloadOptions
): Promise<RuntimeExtensionLoadResult>;
/** 卸载 runtime 扩展（幂等，并使该 id 在途操作失效） */
export declare function unloadRuntimeExtension(id: string): void;
/** 按 id 查询已加载 runtime 扩展（返回副本）；未加载返回 undefined */
export declare function getLoadedRuntimeExtension(
  id: string
): LoadedRuntimeExtension | undefined;
/** 是否已加载指定 runtime 扩展 */
export declare function isRuntimeExtensionLoaded(id: string): boolean;
/** 已加载 runtime 扩展完整快照（按 id 升序，返回副本） */
export declare function listLoadedRuntimeExtensions(): LoadedRuntimeExtension[];
/** 已加载 runtime 扩展轻量快照（按 id 升序） */
export declare function listRuntimeExtensions(): Array<{
  id: string;
  version: string;
  manifest: RuntimeExtensionManifest;
}>;
/** 清空全部已加载 runtime 扩展并使其在途 / 排队操作失效（管理 / 测试辅助） */
export declare function resetRuntimeExtensions(): void;`;

const HOST_CONTRACT_TYPES = `/** 统一响应信封（服务端 ApiResponse 镜像） */
export interface Envelope {
  code: number;
  detail: string;
  requestId?: string;
  timestamp?: string;
}

/** 业务成功码（与后端统一响应壳约定一致） */
export declare const SUCCESS_CODE: number;
/** 判断业务响应是否成功（code === SUCCESS_CODE） */
export declare function isSuccess(res?: { code?: number } | null): boolean;

type RecordType = Record<string, any>;
type ServerErrors = Record<string, string[] | string>;

export type BaseResult = Omit<Envelope, "data"> & {
  errors?: ServerErrors;
};

export type DetailResult<T = RecordType> = Omit<Envelope, "data"> & {
  data: T;
  errors?: ServerErrors;
};

export type ListResult<T = RecordType> = Omit<Envelope, "data"> & {
  data: {
    results: Array<T>;
    total?: number;
    next_cursor?: string | null;
    has_more?: boolean;
    search_columns?: SearchColumnsItem[];
    search_fields?: SearchFieldsItem[];
  };
};

export interface SearchFieldsItem {
  field: string;
  label?: string;
  input_type?: string;
  required?: boolean;
  default?: unknown;
  choices?: ChoiceOption[];
  [key: string]: unknown;
}

export interface SearchColumnsItem {
  field: string;
  label?: string;
  input_type?: string;
  default?: unknown;
  choices?: ChoiceOption[];
  child?: { choices?: ChoiceOption[]; [key: string]: unknown };
  [key: string]: unknown;
}

export interface ChoiceOption {
  value: unknown;
  label?: unknown;
  disabled?: boolean;
  [key: string]: unknown;
}

export type SearchFieldsResult = Omit<Envelope, "data"> & {
  data: SearchFieldsItem[];
};

export type SearchColumnsResult = Omit<Envelope, "data"> & {
  data: SearchColumnsItem[];
};

type ChoicesResult = Omit<Envelope, "data"> & {
  choices_dict: RecordType;
};

/** 接口层基座：插件自有资源继承 BaseApi 即拿到 CRUD 与元数据方法 */
export declare class BaseApi {
  baseApi: string;
  constructor(baseApi: string);
  choices: () => Promise<ChoicesResult>;
  fields: (params?: object) => Promise<SearchFieldsResult>;
  columns: (params?: object) => Promise<SearchColumnsResult>;
  list: <T = RecordType>(params?: object) => Promise<ListResult<T>>;
  create: <T = RecordType>(data?: object) => Promise<DetailResult<T>>;
  retrieve: <T = RecordType>(
    pk: number | string,
    params?: object
  ) => Promise<DetailResult<T>>;
  update: <T = RecordType>(
    pk: number | string,
    data?: object
  ) => Promise<DetailResult<T>>;
  detail: <T = RecordType>(
    pk: number | string,
    params?: object
  ) => Promise<DetailResult<T>>;
  partialUpdate: <T = RecordType>(
    pk: number | string,
    data?: object
  ) => Promise<DetailResult<T>>;
  destroy: (pk: number | string, params?: object) => Promise<BaseResult>;
  batchDestroy: (
    pks: Array<number | string>,
    params?: object
  ) => Promise<BaseResult>;
  recycleList: (params?: object) => Promise<ListResult>;
  recycleRestore: (pks: Array<string | number>) => Promise<BaseResult>;
  recyclePurge: (pks?: Array<string | number>) => Promise<BaseResult>;
  exportData: (params: object) => Promise<unknown>;
  exportAsync: (data?: object) => Promise<BaseResult>;
  importData: (params: object, data: File) => Promise<DetailResult>;
  importValidate: (params: object, data: File) => Promise<DetailResult>;
  importAsync: (params: object, data: File) => Promise<DetailResult>;
}

/** 从统一列表响应壳中解包行数据（data.results） */
export declare function listRows<T>(body: unknown): T[];`;

const HOST_COMPONENT_TYPES = `/** 数据字典项（按类型 code 取启用项） */
export interface DictItem {
  label: string;
  value: string | null;
  color: string | null;
}

/** 字典类型候选（绑定选择器用） */
export interface DictTypeItem {
  code: string;
  label: string;
}

/** 页面权限位表（按动作名索引） */
export interface Auths {
  [key: string]: boolean | undefined;
  list?: boolean;
  create?: boolean;
  update?: boolean;
  upload?: boolean;
  destroy?: boolean;
  retrieve?: boolean;
  exportData?: boolean;
  importData?: boolean;
  batchDestroy?: boolean;
  partialUpdate?: boolean;
  recycleList?: boolean;
  recycleRestore?: boolean;
  recyclePurge?: boolean;
}

/** 页面权限位：按当前组件实例推导 <动作>:<组件名> 权限码 */
export declare function usePageAuth<K extends string = never>(
  nameOrKeys?: string | K[],
  extraKeys?: K[]
): Auths & Record<K, boolean>;

/** 宿主国际化翻译（runtime 扩展组件读取扩展词条，与宿主共用同一 i18n 实例） */
export declare function transformI18n(
  message?: string | Record<string, string>
): string;

/** 清空前端字典缓存（不传 code 清全部） */
export declare function clearDictCache(code?: string): void;
/** 取字典项（带进程内 TTL 缓存与并发去重；失败返回空数组） */
export declare function getDictItems(code: string): Promise<DictItem[]>;
/** 按 value 反查字典项（找不到返回 undefined） */
export declare function getDictItem(
  code: string,
  value: string | number | null | undefined
): Promise<DictItem | undefined>;
/** 组件内字典消费：返回响应式 items / loading 与 refresh */
export declare function useDict(code: string): {
  items: Ref<DictItem[]>;
  loading: Ref<boolean>;
  refresh: () => void;
};

/** 宿主扩展槽位 props */
export interface ExtensionSlotProps {
  /** 宿主槽位名（如 navbar-actions） */
  name: string;
}

/** 宿主组件（按 Vue Component 简化声明，模板 / JSX 可正常使用） */
export declare const RePlusPage: Component;
export declare const DataTable: Component;
export declare const ReStateContainer: Component;
export declare const ExtensionSlot: Component;`;

const HOST_PAGE_TYPES = `/** 列表页列配置（宿主复杂类型，按简化形态声明并保留开放索引签名） */
export interface PageColumn {
  prop?: string;
  label?: string;
  valueType?: string;
  hide?: boolean | ((...args: unknown[]) => boolean);
  slot?: string;
  headerSlot?: string;
  cellRenderer?: (data: unknown) => VNode | string;
  headerRenderer?: (data: unknown) => VNode | string;
  sortable?: boolean | "custom";
  lookups?: string[];
  renderField?: (
    value: unknown,
    onChange: (value: unknown) => void,
    props: PageColumn
  ) => VNode | Component;
  fieldProps?: Record<string, unknown>;
  _column?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PageTableColumn extends PageColumn {
  prop?: string;
}

interface ApiAuthProps {
  [key: string]: unknown;
  list?: string | boolean | null;
  importData?: string | boolean | null;
  exportData?: string | boolean | null;
  create?: string | boolean | null;
  destroy?: string | boolean | null;
  update?: string | boolean | null;
  retrieve?: string | boolean | null;
  partialUpdate?: string | boolean | null;
  fields?: string | boolean | null;
  batchDestroy?: string | boolean | null;
  recycleList?: string | boolean | null;
  recycleRestore?: string | boolean | null;
  recyclePurge?: string | boolean | null;
  changeHistory?: string | boolean | null;
}

/** 列表页组件 props（宿主复杂类型，按简化形态声明） */
export interface RePlusPageProps {
  api: Partial<BaseApi>;
  auth: Partial<ApiAuthProps>;
  title?: string;
  pageHead?: boolean;
  pageSubtitle?: string;
  statePolicy?: "framework" | "legacy";
  selection?: boolean;
  immediate?: boolean;
  operation?: boolean;
  isTree?: boolean;
  tableBar?: boolean;
  localeName?: string;
  searchResultFormat?: <T = RecordType[]>(data: T[]) => T[];
  listColumnsFormat?: (columns: PageTableColumn[]) => PageTableColumn[];
  detailColumnsFormat?: (columns: PageColumn[]) => PageColumn[];
  searchColumnsFormat?: (columns: PageColumn[]) => PageColumn[];
  beforeSearchSubmit?: <T = RecordType>(params: T) => T;
  addOrEditOptions?: {
    title?: string;
    props?: Record<string, unknown>;
    apiReq?: (
      formOptions: Record<string, unknown> & { formData: RecordType }
    ) => Promise<unknown> | undefined;
  };
  operationButtonsProps?: Record<string, unknown>;
  tableBarButtonsProps?: Record<string, unknown>;
  recycleBin?: boolean | Array<Record<string, unknown>>;
  allowAsyncExport?: boolean;
  savedViews?: boolean;
  advancedFilter?: boolean;
  fetchSearchFields?: boolean;
  viewedRow?: boolean | Record<string, unknown>;
  [key: string]: unknown;
}

export interface DefineListPageContext<TApi extends object, K extends string> {
  api: TApi;
  auth: Auths & Record<K, boolean>;
  tableRef: Ref<unknown>;
  localeName: string;
  t: (key: string, ...args: unknown[]) => string;
  locale: { readonly value: string };
}

export interface DefineListPageColumnsContext<
  TApi extends object,
  K extends string
> extends DefineListPageContext<TApi, K> {
  columns: PageTableColumn[];
}

export interface DefineListPageButtons {
  tableBarButtonsProps?: unknown;
  operationButtonsProps?: unknown;
}

export interface DefineListPageOptions<
  TApi extends object,
  K extends string = never
> {
  api: TApi;
  localeName: string;
  extraAuth?: K[];
  authSuffix?: string;
  columns?: (
    ctx: DefineListPageColumnsContext<TApi, K>
  ) => PageTableColumn[] | void;
  buttons?: (ctx: DefineListPageContext<TApi, K>) => DefineListPageButtons;
  formOptions?: (
    ctx: DefineListPageContext<TApi, K>
  ) => RePlusPageProps["addOrEditOptions"] | undefined;
}

export interface DefineListPageResult<
  TApi extends object,
  K extends string = never
> {
  api: TApi;
  auth: Auths & Record<K, boolean>;
  tableRef: Ref<unknown>;
  t: (key: string, ...args: unknown[]) => string;
  addOrEditOptions?: RePlusPageProps["addOrEditOptions"];
  listColumnsFormat?: (columns: PageTableColumn[]) => PageTableColumn[];
  tableBarButtonsProps?: unknown;
  operationButtonsProps?: unknown;
}

/** 列表页装配工厂：收敛 useI18n + reactive(api) + usePageAuth + 列/按钮/表单接线 */
export declare function defineListPage<
  TApi extends object,
  K extends string = never
>(options: DefineListPageOptions<TApi, K>): DefineListPageResult<TApi, K>;`;

const HOST_OVERLAY_TYPES = `/** 弹层按钮配置（宿主简化类型） */
export interface OverlayButtonProps {
  label: string;
  code?: string;
  size?: "large" | "default" | "small";
  type?: "primary" | "success" | "warning" | "danger" | "info";
  plain?: boolean;
  text?: boolean;
  link?: boolean;
  round?: boolean;
  disabled?: boolean;
  loading?: boolean;
  [key: string]: unknown;
}

/** 弹层载荷通道（类型化）：读取 / 覆盖当前载荷 */
interface DialogPayloadApi<T> {
  getData: () => T;
  setData: (data: T | ((prev: T) => T)) => void;
}

/** 对话框选项（宿主复杂类型，按简化形态声明） */
export interface DialogOptions<T = Record<string, unknown>> {
  visible?: boolean;
  title?: string;
  width?: string;
  fullscreen?: boolean;
  top?: string;
  modal?: boolean;
  appendToBody?: boolean;
  destroyOnClose?: boolean;
  closeOnClickModal?: boolean;
  closeOnPressEscape?: boolean;
  showClose?: boolean;
  beforeClose?: (done: (cancel?: boolean) => void) => void;
  payload?: T;
  getData?: () => T;
  setData?: (data: T | ((prev: T) => T)) => void;
  props?: Record<string, unknown>;
  hideFooter?: boolean;
  sureBtnLoading?: boolean;
  sureBtnText?: string;
  headerRenderer?: (ctx: {
    close: () => void;
    titleId: string;
    titleClass: string;
  }) => VNode | Component;
  contentRenderer?: (ctx: {
    options: DialogOptions<T>;
    index: number;
  }) => VNode | Component;
  footerRenderer?: (ctx: {
    options: DialogOptions<T>;
    index: number;
  }) => VNode | Component;
  footerButtons?: Array<OverlayButtonProps>;
  open?: (ctx: { options: DialogOptions<T>; index: number }) => void;
  close?: (ctx: { options: DialogOptions<T>; index: number }) => void;
  closeCallBack?: (ctx: {
    options: DialogOptions<T>;
    index: number;
    args?: { command: "cancel" | "sure" | "close" };
  }) => void;
  [key: string]: unknown;
}

/** 抽屉载荷通道（类型化）：读取 / 覆盖当前载荷 */
interface DrawerPayloadApi<T> {
  getData: () => T;
  setData: (data: T | ((prev: T) => T)) => void;
}

/** 抽屉选项（宿主复杂类型，按简化形态声明） */
export interface DrawerOptions<T = Record<string, unknown>> {
  visible?: boolean;
  title?: string;
  direction?: "rtl" | "ltr" | "ttb" | "btt";
  size?: string | number;
  resizable?: boolean;
  modal?: boolean;
  appendToBody?: boolean;
  appendTo?: string;
  destroyOnClose?: boolean;
  closeOnClickModal?: boolean;
  closeOnPressEscape?: boolean;
  showClose?: boolean;
  beforeClose?: (done: (cancel?: boolean) => void) => void;
  payload?: T;
  getData?: () => T;
  setData?: (data: T | ((prev: T) => T)) => void;
  props?: Record<string, unknown>;
  hideFooter?: boolean;
  sureBtnLoading?: boolean;
  sureBtnText?: string;
  headerRenderer?: (ctx: {
    close: () => void;
    titleId: string;
    titleClass: string;
  }) => VNode | Component;
  contentRenderer?: (ctx: {
    options: DrawerOptions<T>;
    index: number;
  }) => VNode | Component;
  footerRenderer?: (ctx: {
    options: DrawerOptions<T>;
    index: number;
  }) => VNode | Component;
  footerButtons?: Array<OverlayButtonProps>;
  open?: (ctx: { options: DrawerOptions<T>; index: number }) => void;
  close?: (ctx: { options: DrawerOptions<T>; index: number }) => void;
  closeCallBack?: (ctx: {
    options: DrawerOptions<T>;
    index: number;
    args?: { command: "cancel" | "sure" | "close" };
  }) => void;
  [key: string]: unknown;
}

/** 弹层：命令式 API（ReDialog 同一内核）；传入 payload 时返回类型化载荷通道 */
export declare function addDialog<T>(
  options: DialogOptions<T> & { payload: T }
): DialogPayloadApi<T>;
export declare function addDialog(options: DialogOptions): void;

/** 弹层：命令式 API（ReDrawer 同一内核）；传入 payload 时返回类型化载荷通道 */
export declare function addDrawer<T>(
  options: DrawerOptions<T> & { payload: T }
): DrawerPayloadApi<T>;
export declare function addDrawer(options: DrawerOptions): void;`;

const DECLARATION_SECTIONS = [
  HEADER,
  PLUGIN_EXTENSION_TYPES,
  EXTENSION_POINT_TYPES,
  RUNTIME_EXTENSION_TYPES,
  HOST_CONTRACT_TYPES,
  HOST_COMPONENT_TYPES,
  HOST_PAGE_TYPES,
  HOST_OVERLAY_TYPES
];

/** 生成自包含 `index.d.ts` 文本（不引用任何宿主源码路径） */
export function renderSelfContainedDeclaration() {
  return `${DECLARATION_SECTIONS.join("\n\n")}\n`;
}

/** 从声明文本中收集导出名、模块说明符与语法错误数 */
function inspectDeclaration(dts) {
  const sourceFile = ts.createSourceFile(
    "index.d.ts",
    dts,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const names = new Set();
  const specifiers = [];
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      specifiers.push(statement.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier) {
        specifiers.push(statement.moduleSpecifier.text);
      }
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          names.add(element.name.text);
        }
      }
      continue;
    }
    const modifiers = statement.modifiers ?? [];
    const exported = modifiers.some(
      m => m.kind === ts.SyntaxKind.ExportKeyword
    );
    if (!exported) continue;
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          names.add(declaration.name.text);
        }
      }
      continue;
    }
    if (statement.name && ts.isIdentifier(statement.name)) {
      names.add(statement.name.text);
    }
  }
  for (const match of dts.matchAll(/import\s*\(\s*["']([^"']+)["']\s*\)/g)) {
    specifiers.push(match[1]);
  }
  return {
    names,
    specifiers,
    parseErrors: sourceFile.parseDiagnostics.length
  };
}

/** 校验声明自包含性与导出面覆盖；返回问题列表（空数组表示通过） */
export function validateSelfContainedDeclaration(dts, facadeExports) {
  const problems = [];
  const { names, specifiers, parseErrors } = inspectDeclaration(dts);
  if (parseErrors > 0) problems.push("index.d.ts 不是合法 TypeScript 声明语法");
  for (const snippet of FORBIDDEN_SNIPPETS) {
    if (dts.includes(snippet)) {
      problems.push(`index.d.ts 残留宿主路径特征：${snippet}`);
    }
  }
  if (/from\s+["']\.\.?\//.test(dts) || /import\s*\(\s*["']\.\.?\//.test(dts)) {
    problems.push("index.d.ts 残留相对路径导入");
  }
  for (const specifier of specifiers) {
    if (!ALLOWED_TYPE_IMPORTS.has(specifier)) {
      problems.push(`index.d.ts 引用了未允许的模块：${specifier}`);
    }
  }
  if (facadeExports) {
    const missing = [...facadeExports.runtime, ...facadeExports.types].filter(
      name => !names.has(name)
    );
    if (missing.length > 0) {
      problems.push(`index.d.ts 缺少门面导出：${missing.join(", ")}`);
    }
  }
  const missingKeys = REQUIRED_DECLARATION_SYMBOLS.filter(
    name => !names.has(name)
  );
  if (missingKeys.length > 0) {
    problems.push(`index.d.ts 缺少关键符号：${missingKeys.join(", ")}`);
  }
  return problems;
}
