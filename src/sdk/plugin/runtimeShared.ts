/**
 * runtime 扩展共享运行时：宿主经同源 import map 暴露的模块清单与解析工具。
 *
 * 扩展入口 bundle 以裸说明符（`vue` / `element-plus` / `@xadmin-io/sdk` 等）外置，
 * 浏览器经宿主注入的 import map 解析到宿主 shim 模块，从而与宿主共享同一份
 * Vue / Element Plus / Pinia / Vue Router / ECharts 实例与 `@xadmin-io/sdk`。
 * 本模块保持零依赖，供宿主构建插件、单测与扩展作者工具链共用。
 */
export const RUNTIME_SHARED_DEV_DIR = "src/sdk/runtimeShims";
export const RUNTIME_SHARED_RUNTIME_DIR = "static/runtime";

/** 宿主共享运行时支持的裸模块说明符（import map 键） */
export const RUNTIME_SHARED_SPECIFIERS = [
  "vue",
  "vue-router",
  "pinia",
  "element-plus",
  "echarts",
  "@xadmin-io/sdk"
] as const;

export type RuntimeSharedSpecifier = (typeof RUNTIME_SHARED_SPECIFIERS)[number];

export interface RuntimeSharedModuleDefinition {
  specifier: RuntimeSharedSpecifier;
  /** 宿主 shim 文件名（位于 src/sdk/runtimeShims，开发模式按源码路径提供） */
  shim: string;
  /** 构建产物文件名（位于 static/runtime） */
  buildFile: string;
}

const SHARED_MODULE_DEFINITIONS: readonly RuntimeSharedModuleDefinition[] = [
  { specifier: "vue", shim: "vue.ts", buildFile: "vue.js" },
  {
    specifier: "vue-router",
    shim: "vue-router.ts",
    buildFile: "vue-router.js"
  },
  { specifier: "pinia", shim: "pinia.ts", buildFile: "pinia.js" },
  {
    specifier: "element-plus",
    shim: "element-plus.ts",
    buildFile: "element-plus.js"
  },
  { specifier: "echarts", shim: "echarts.ts", buildFile: "echarts.js" },
  {
    specifier: "@xadmin-io/sdk",
    shim: "xadmin-sdk.ts",
    buildFile: "xadmin-sdk.js"
  }
];

/** 共享模块定义表：shim 文件仅做同源再导出，不复制实现 */
export const RUNTIME_SHARED_MODULES: readonly RuntimeSharedModuleDefinition[] =
  Object.freeze(SHARED_MODULE_DEFINITIONS.map(item => Object.freeze(item)));

export interface RuntimeSharedImportMapOptions {
  /** dev：映射到 src/sdk/runtimeShims；build：映射到 static/runtime */
  mode?: "dev" | "build";
  /** 站点部署基路径（如 "/" 或 "/admin/"） */
  base?: string;
}

export interface RuntimeSharedImportMap {
  imports: Record<string, string>;
}

function normalizeBaseUrl(base: string | undefined): string {
  const raw = (base ?? "/").trim();
  if (raw === "" || raw === "." || raw === "./") return "/";
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/** 按裸说明符查询共享模块定义（非白名单说明符返回 undefined） */
export function resolveRuntimeSharedModule(
  specifier: string
): RuntimeSharedModuleDefinition | undefined {
  return RUNTIME_SHARED_MODULES.find(item => item.specifier === specifier);
}

/** 构造单个共享模块的宿主模块入口 URL */
export function runtimeSharedShimUrl(
  specifier: RuntimeSharedSpecifier,
  options: RuntimeSharedImportMapOptions = {}
): string {
  const definition = resolveRuntimeSharedModule(specifier);
  if (!definition) {
    throw new Error(`不支持的共享运行时模块：${specifier}`);
  }
  const base = normalizeBaseUrl(options.base);
  const relative =
    options.mode === "dev"
      ? `${RUNTIME_SHARED_DEV_DIR}/${definition.shim}`
      : `${RUNTIME_SHARED_RUNTIME_DIR}/${definition.buildFile}`;
  return `${base}${relative}`;
}

/** 构造宿主注入的 import map（全部已支持共享模块，键为裸说明符） */
export function buildRuntimeSharedImportMap(
  options: RuntimeSharedImportMapOptions = {}
): RuntimeSharedImportMap {
  const imports: Record<string, string> = {};
  for (const item of RUNTIME_SHARED_MODULES) {
    imports[item.specifier] = runtimeSharedShimUrl(item.specifier, options);
  }
  return { imports };
}
