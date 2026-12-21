import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import {
  collectDisabledFiles,
  listModuleLocaleFiles,
  loadManifest,
  ownerOfFile,
  resolveEnabledModules,
  validateManifest,
  type ModuleManifest,
  type ModuleResolution,
  type OwnedFile
} from "../scripts/module-manifest-lib.mjs";
import {
  collectEnabledModuleLocaleEntries,
  collectExtensionLocaleEntries,
  extensionIdFromRepoPath,
  renderExtensionLocaleLoaderCode,
  renderModuleLocaleLoaderCode,
  type ExtensionLocaleEntry,
  type ModuleLocaleEntry
} from "./moduleLocales.ts";
import { buildModuleBuildReport } from "./moduleReport.ts";

export {
  buildModuleBuildReport,
  type ModuleBuildReport,
  type ModuleBuildReportOptions
} from "./moduleReport.ts";

/**
 * 构建期模块裁剪插件：
 * - 用虚拟模块替换视图 / 全屏路由声明加载表，按 `VITE_MODULE_PRESET` 等环境变量
 *   与清单归属规则过滤文件；未归属任何模块的共享页面与 `src/extensions/**` 始终保留；
 * - 支持 `VITE_PACKAGE_DISABLE` 按官方包停用其归属模块，无模块包只告警不失败；
 * - 构建结束时断言产物模块图不含禁用模块归属文件，违反即构建失败；
 * - 设置 `XADMIN_MODULE_BUILD_REPORT` 时写出 JSON 报告。
 */
const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

export const VIEW_LOADERS_VIRTUAL_ID = "virtual:xadmin-module-view-loaders";
export const ROUTE_DECLARATIONS_VIRTUAL_ID =
  "virtual:xadmin-module-route-declarations";
export const MODULE_LOCALES_VIRTUAL_ID = "virtual:xadmin-module-locales";

const RESOLVED_VIEW_LOADERS_ID = `\0${VIEW_LOADERS_VIRTUAL_ID}`;
const RESOLVED_ROUTE_DECLARATIONS_ID = `\0${ROUTE_DECLARATIONS_VIRTUAL_ID}`;
const RESOLVED_MODULE_LOCALES_ID = `\0${MODULE_LOCALES_VIRTUAL_ID}`;

/** 三个虚拟模块（含 `\0` 前缀）在 dev moduleGraph 中的节点 id */
export const VIRTUAL_DEV_MODULE_IDS = [
  RESOLVED_VIEW_LOADERS_ID,
  RESOLVED_ROUTE_DECLARATIONS_ID,
  RESOLVED_MODULE_LOCALES_ID
] as const;

const DEV_WATCH_DIRS = ["src/views", "src/extensions", "src/modules"];
const DEV_WATCH_EVENTS = ["add", "unlink", "addDir", "unlinkDir"] as const;

export interface ModulePruneDevInvalidationTarget {
  moduleGraph?: {
    getModuleById(id: string): unknown;
    invalidateModule(module: unknown): void;
  };
  ws?: { send(payload: { type: "full-reload"; path?: string }): void };
}

export interface ModulePruneDevContext extends ModulePruneDevInvalidationTarget {
  rootDir: string;
  clearCache: () => void;
}

export interface ModulePruneDevServerLike extends ModulePruneDevInvalidationTarget {
  watcher: {
    on(event: string, listener: (file: string) => void): unknown;
  };
}

const WALK_SKIP_DIRS = new Set([
  "node_modules",
  "__tests__",
  "dist",
  "coverage"
]);
const VIEW_FILE_RE = /\.(vue|tsx)$/;

interface RepoFile {
  /** 仓库相对路径（POSIX，无前导斜杠） */
  repo: string;
  /** 虚拟模块键（/src/...） */
  key: string;
  /** 归属模块 id（共享文件与扩展为 null） */
  module: string | null;
}

interface VirtualFiles {
  viewLoaders: RepoFile[];
  menuViews: RepoFile[];
  routeDeclarations: RepoFile[];
  localeEntries: ModuleLocaleEntry[];
  extensionLocaleEntries: ExtensionLocaleEntry[];
}

export interface VirtualModuleSource {
  /** 视图加载表的键（/src/views/... 或 /src/extensions/...） */
  viewLoaderFiles: string[];
  /** 菜单组件清单的键（仅 .vue） */
  menuViewKeys: string[];
  /** 全屏路由声明文件的键 */
  routeDeclarationFiles: string[];
  /** 启用模块的语言包顶层命名空间入口（模块 id 列表） */
  localeModuleIds: string[];
  /** 源码扩展的语言包入口（扩展 id 列表，按扩展懒加载） */
  extensionLocaleIds: string[];
  viewLoaderCode: string;
  routeDeclarationCode: string;
  localeLoaderCode: string;
}

export interface VirtualSourceOptions {
  rootDir?: string;
  manifest: ModuleManifest;
  enabled: readonly string[] | Set<string>;
}

export interface BundleChunkLike {
  type?: string;
  modules?: Record<string, unknown>;
  moduleIds?: readonly string[];
}

export interface ForbiddenModuleUsage {
  module: string;
  file: string;
  moduleId: string;
  chunk?: string;
}

export interface ModulePrunePluginOptions {
  /** 客户端仓库根目录（默认按本文件位置推导） */
  rootDir?: string;
  /** 模块启用解析所用环境变量（默认 process.env） */
  env?: Record<string, string | undefined>;
  /** 清单数据（默认读 src/modules/manifest.json） */
  manifest?: ModuleManifest;
}

function isSkippedFileName(name: string): boolean {
  if (name.startsWith(".")) return true;
  if (name.endsWith(".d.ts")) return true;
  return /\.(spec|test)\.(ts|tsx|js|jsx|mjs|cjs|vue)$/.test(name);
}

/** 枚举仓库内某目录下的文件，返回相对仓库根的 POSIX 路径 */
function walkRepoFiles(
  rootDir: string,
  relDir: string,
  out: string[] = []
): string[] {
  const dir = path.join(rootDir, ...relDir.split("/"));
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    if (entry.isDirectory()) {
      if (WALK_SKIP_DIRS.has(entry.name)) continue;
      walkRepoFiles(rootDir, `${relDir}/${entry.name}`, out);
    } else if (!isSkippedFileName(entry.name)) {
      out.push(`${relDir}/${entry.name}`);
    }
  }
  return out;
}

function toEnabledSet(enabled: readonly string[] | Set<string>): Set<string> {
  return enabled instanceof Set ? enabled : new Set(enabled);
}

/** 判定仓库文件是否应进入加载表：扩展始终保留，视图按模块启用状态过滤 */
function isVirtualFileEnabled(
  repoPath: string,
  manifest: ModuleManifest,
  enabled: Set<string>
): boolean {
  if (repoPath.startsWith("src/extensions/")) return true;
  if (!repoPath.startsWith("src/views/")) return false;
  const relative = repoPath.slice("src/views/".length);
  const moduleId = ownerOfFile("views", relative, manifest);
  return !moduleId || enabled.has(moduleId);
}

function toRepoFile(repo: string, module: string | null = null): RepoFile {
  return { repo, key: `/${repo}`, module };
}

/** 视图文件归属模块 id：共享视图与扩展返回 null */
function viewOwnerOf(repo: string, manifest: ModuleManifest): string | null {
  if (!repo.startsWith("src/views/")) return null;
  return ownerOfFile("views", repo.slice("src/views/".length), manifest);
}

/** 收集启用模块与共享页面对应的视图、菜单清单、路由声明与语言包入口 */
function collectVirtualFiles(
  rootDir: string,
  manifest: ModuleManifest,
  enabled: Set<string>
): VirtualFiles {
  const viewRepoFiles = walkRepoFiles(rootDir, "src/views");
  const extensionRepoFiles = walkRepoFiles(rootDir, "src/extensions");
  const loaderRepos = [
    ...viewRepoFiles.filter(
      repo =>
        VIEW_FILE_RE.test(repo) && isVirtualFileEnabled(repo, manifest, enabled)
    ),
    ...extensionRepoFiles.filter(repo => VIEW_FILE_RE.test(repo))
  ].sort();
  const viewLoaders = loaderRepos.map(repo =>
    toRepoFile(repo, viewOwnerOf(repo, manifest))
  );
  const menuViews = viewLoaders.filter(item => item.key.endsWith(".vue"));
  const routeRepos = [
    ...viewRepoFiles.filter(
      repo =>
        repo.endsWith("/routes.ts") &&
        isVirtualFileEnabled(repo, manifest, enabled)
    ),
    ...extensionRepoFiles.filter(repo => repo.endsWith("/routes.ts"))
  ].sort();
  return {
    viewLoaders,
    menuViews,
    routeDeclarations: routeRepos.map(repo => toRepoFile(repo)),
    localeEntries: collectEnabledModuleLocaleEntries(
      rootDir,
      manifest,
      enabled
    ),
    extensionLocaleEntries: collectExtensionLocaleEntries(rootDir)
  };
}

function renderViewLoaderCode(files: VirtualFiles): string {
  const localeModules = new Set(files.localeEntries.map(item => item.module));
  const extensionLocales = new Set(
    files.extensionLocaleEntries.map(item => item.extension)
  );
  const i18nImports: string[] = [];
  if (localeModules.size > 0) i18nImports.push("ensureModuleLocale");
  if (
    files.viewLoaders.some(item => {
      const extensionId = extensionIdFromRepoPath(item.key);
      return Boolean(extensionId && extensionLocales.has(extensionId));
    })
  ) {
    i18nImports.push("ensureExtensionLocale");
  }
  const lines = [
    "// 由模块裁剪 Vite 插件按 src/modules/manifest.json 生成，请勿手工编辑"
  ];
  if (i18nImports.length > 0) {
    lines.push(`import { ${i18nImports.join(", ")} } from "@/plugins/i18n";`);
  }
  lines.push("export const viewLoaders = {");
  for (const item of files.viewLoaders) {
    const extensionId = extensionIdFromRepoPath(item.key);
    if (item.module && localeModules.has(item.module)) {
      lines.push(
        `  ${JSON.stringify(item.key)}: async () => {`,
        `    await ensureModuleLocale(${JSON.stringify(item.module)});`,
        `    return import(${JSON.stringify(item.key)});`,
        `  },`
      );
    } else if (extensionId && extensionLocales.has(extensionId)) {
      lines.push(
        `  ${JSON.stringify(item.key)}: async () => {`,
        `    await ensureExtensionLocale(${JSON.stringify(extensionId)});`,
        `    return import(${JSON.stringify(item.key)});`,
        `  },`
      );
    } else {
      lines.push(
        `  ${JSON.stringify(item.key)}: () => import(${JSON.stringify(item.key)}),`
      );
    }
  }
  lines.push("};", "export const menuViewKeys = [");
  for (const item of files.menuViews) {
    lines.push(`  ${JSON.stringify(item.key)},`);
  }
  lines.push("];", "export default viewLoaders;", "");
  return lines.join("\n");
}

function renderRouteDeclarationCode(files: VirtualFiles): string {
  const extensionLocales = new Set(
    files.extensionLocaleEntries.map(item => item.extension)
  );
  const wrapsExtension = files.routeDeclarations.some(item => {
    const extensionId = extensionIdFromRepoPath(item.key);
    return Boolean(extensionId && extensionLocales.has(extensionId));
  });
  const lines = [
    "// 由模块裁剪 Vite 插件生成：启动期 eager 路由声明（按启用模块过滤）"
  ];
  if (wrapsExtension) {
    lines.push(
      'import { wrapExtensionRouteDeclarations } from "@/plugins/extensionRouteLocales";'
    );
  }
  files.routeDeclarations.forEach((item, index) => {
    lines.push(
      `import * as routeDeclaration${index} from ${JSON.stringify(item.key)};`
    );
  });
  lines.push("export const routeDeclarations = {");
  files.routeDeclarations.forEach((item, index) => {
    const extensionId = extensionIdFromRepoPath(item.key);
    const value =
      extensionId && extensionLocales.has(extensionId)
        ? `wrapExtensionRouteDeclarations(routeDeclaration${index}, ${JSON.stringify(extensionId)})`
        : `routeDeclaration${index}`;
    lines.push(`  ${JSON.stringify(item.key)}: ${value},`);
  });
  lines.push("};", "export default routeDeclarations;", "");
  return lines.join("\n");
}

/** 生成虚拟模块源码（供插件与单测复用） */
export function buildVirtualModuleSource(
  options: VirtualSourceOptions
): VirtualModuleSource {
  const rootDir = options.rootDir ?? CLIENT_ROOT;
  const files = collectVirtualFiles(
    rootDir,
    options.manifest,
    toEnabledSet(options.enabled)
  );
  return {
    viewLoaderFiles: files.viewLoaders.map(item => item.key),
    menuViewKeys: files.menuViews.map(item => item.key),
    routeDeclarationFiles: files.routeDeclarations.map(item => item.key),
    localeModuleIds: files.localeEntries.map(item => item.module),
    extensionLocaleIds: files.extensionLocaleEntries.map(
      item => item.extension
    ),
    viewLoaderCode: renderViewLoaderCode(files),
    routeDeclarationCode: renderRouteDeclarationCode(files),
    localeLoaderCode: [
      renderModuleLocaleLoaderCode(files.localeEntries),
      renderExtensionLocaleLoaderCode(files.extensionLocaleEntries)
    ].join("\n")
  };
}

/** 规范化 Rollup 模块 id 为仓库相对路径（去虚拟前缀 / query / 绝对根前缀） */
export function normalizeModuleId(
  id: string,
  rootDir: string = CLIENT_ROOT
): string {
  let value = id.startsWith("\0") ? id.slice(1) : id;
  const queryIndex = value.indexOf("?");
  if (queryIndex !== -1) value = value.slice(0, queryIndex);
  value = value.replace(/\\/g, "/");
  const root = rootDir.replace(/\\/g, "/").replace(/\/+$/, "");
  if (value.startsWith(`${root}/`)) return value.slice(root.length + 1);
  if (value.startsWith("src/")) return value;
  if (value.startsWith("/src/")) return value.slice(1);
  return value.replace(/^\/+/, "");
}

function collectChunkModuleIds(
  bundle: Record<string, BundleChunkLike>
): Array<{ id: string; chunk: string }> {
  const rows: Array<{ id: string; chunk: string }> = [];
  for (const [chunkName, chunk] of Object.entries(bundle)) {
    if (!chunk || chunk.type !== "chunk") continue;
    if (Array.isArray(chunk.moduleIds)) {
      for (const id of chunk.moduleIds) rows.push({ id, chunk: chunkName });
    }
    if (chunk.modules) {
      for (const id of Object.keys(chunk.modules)) {
        rows.push({ id, chunk: chunkName });
      }
    }
  }
  return rows;
}

export interface ForbiddenUsageOptions {
  bundle: Record<string, BundleChunkLike>;
  moduleIds?: Iterable<string>;
  forbiddenFiles: readonly OwnedFile[];
  rootDir?: string;
}

/** 在产物 chunk 与模块图中查找禁用模块归属文件，返回排序后的命中列表 */
export function findForbiddenModuleUsages(
  options: ForbiddenUsageOptions
): ForbiddenModuleUsage[] {
  const rootDir = options.rootDir ?? CLIENT_ROOT;
  const forbidden = new Map<string, string>();
  for (const item of options.forbiddenFiles) {
    const key = item.path.startsWith("/") ? item.path.slice(1) : item.path;
    forbidden.set(key, item.module);
  }
  const seen = new Set<string>();
  const usages: ForbiddenModuleUsage[] = [];
  const check = (rawId: string, chunk?: string) => {
    const rel = normalizeModuleId(rawId, rootDir);
    const moduleId = forbidden.get(rel);
    if (!moduleId) return;
    const key = `${moduleId}|${rel}`;
    if (seen.has(key)) return;
    seen.add(key);
    usages.push({ module: moduleId, file: `/${rel}`, moduleId: rawId, chunk });
  };
  for (const row of collectChunkModuleIds(options.bundle)) {
    check(row.id, row.chunk);
  }
  if (options.moduleIds) {
    for (const id of options.moduleIds) check(id);
  }
  return usages.sort(
    (a, b) =>
      a.file.localeCompare(b.file) || a.moduleId.localeCompare(b.moduleId)
  );
}

function createSourceReader(
  rootDir: string,
  manifest: ModuleManifest,
  enabled: Set<string>
): { get: () => VirtualModuleSource; reset: () => void } {
  let source: VirtualModuleSource | undefined;
  return {
    get: () => {
      if (!source) {
        source = buildVirtualModuleSource({ rootDir, manifest, enabled });
      }
      return source;
    },
    reset: () => {
      source = undefined;
    }
  };
}

function toRepoRelative(filePath: string, rootDir: string): string {
  if (!filePath || filePath.startsWith("\0")) return "";
  return path
    .relative(rootDir, path.resolve(rootDir, filePath))
    .replace(/\\/g, "/");
}

/** 判断文件事件路径是否位于 `src/views`、`src/extensions`、`src/modules` 下 */
export function isModulePruneWatchPath(
  filePath: string,
  rootDir: string = CLIENT_ROOT
): boolean {
  const rel = toRepoRelative(filePath, rootDir);
  if (!rel || rel.startsWith("..")) return false;
  return DEV_WATCH_DIRS.some(dir => rel === dir || rel.startsWith(`${dir}/`));
}

/** 令三个虚拟模块在 moduleGraph 中失效并触发整页刷新 */
export function invalidateModulePruneVirtualModules(
  target: ModulePruneDevInvalidationTarget
): void {
  const graph = target.moduleGraph;
  if (graph) {
    for (const id of VIRTUAL_DEV_MODULE_IDS) {
      const mod = graph.getModuleById(id);
      if (mod) graph.invalidateModule(mod);
    }
  }
  target.ws?.send({ type: "full-reload" });
}

/** 处理单个文件系统事件：命中监听目录时清缓存、失效虚拟模块并整页刷新 */
export function handleModulePruneWatchEvent(
  event: string,
  filePath: string,
  context: ModulePruneDevContext
): boolean {
  if (!(DEV_WATCH_EVENTS as readonly string[]).includes(event)) return false;
  if (!isModulePruneWatchPath(filePath, context.rootDir)) return false;
  context.clearCache();
  invalidateModulePruneVirtualModules(context);
  return true;
}

/** 在 Vite dev server 的 watcher 上注册模块裁剪热失效监听 */
export function registerModulePruneDevWatcher(
  watcher: ModulePruneDevServerLike["watcher"],
  context: ModulePruneDevContext
): void {
  for (const event of DEV_WATCH_EVENTS) {
    watcher.on(event, filePath => {
      handleModulePruneWatchEvent(event, filePath, context);
    });
  }
}

function writeBuildReport(
  env: Record<string, string | undefined>,
  context: {
    rootDir: string;
    manifest: ModuleManifest;
    resolution: ModuleResolution;
    source: VirtualModuleSource;
  }
): void {
  const reportPath = env.XADMIN_MODULE_BUILD_REPORT;
  if (!reportPath) return;
  const report = buildModuleBuildReport({
    manifest: context.manifest,
    rootDir: context.rootDir,
    resolution: context.resolution,
    viewLoaderFiles: context.source.viewLoaderFiles,
    routeDeclarationFiles: context.source.routeDeclarationFiles
  });
  const target = path.resolve(context.rootDir, reportPath);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, `${JSON.stringify(report, null, 2)}\n`, "utf8");
}

export function modulePrunePlugin(
  options: ModulePrunePluginOptions = {}
): Plugin {
  const rootDir = options.rootDir ?? CLIENT_ROOT;
  const env = options.env ?? process.env;
  const manifest = options.manifest ?? loadManifest(rootDir);
  const validation = validateManifest(manifest, { rootDir });
  if (!validation.ok) {
    throw new Error(
      `模块清单校验失败：\n${validation.errors.map(item => `  - ${item}`).join("\n")}`
    );
  }
  const resolution = resolveEnabledModules(
    env,
    manifest
  ) as ModuleResolution & {
    warnings?: string[];
  };
  const enabled = new Set(resolution.enabled);
  const sourceReader = createSourceReader(rootDir, manifest, enabled);

  return {
    name: "xadmin:module-prune",
    enforce: "pre",
    buildStart() {
      for (const warning of resolution.warnings ?? []) this.warn(warning);
    },
    configureServer(server) {
      registerModulePruneDevWatcher(server.watcher, {
        rootDir,
        clearCache: () => sourceReader.reset(),
        moduleGraph: server.moduleGraph,
        ws: server.ws
      });
    },
    resolveId(id) {
      if (id === VIEW_LOADERS_VIRTUAL_ID) return RESOLVED_VIEW_LOADERS_ID;
      if (id === ROUTE_DECLARATIONS_VIRTUAL_ID) {
        return RESOLVED_ROUTE_DECLARATIONS_ID;
      }
      if (id === MODULE_LOCALES_VIRTUAL_ID) return RESOLVED_MODULE_LOCALES_ID;
      return null;
    },
    load(id) {
      if (id === RESOLVED_VIEW_LOADERS_ID) {
        return sourceReader.get().viewLoaderCode;
      }
      if (id === RESOLVED_ROUTE_DECLARATIONS_ID) {
        return sourceReader.get().routeDeclarationCode;
      }
      if (id === RESOLVED_MODULE_LOCALES_ID) {
        return sourceReader.get().localeLoaderCode;
      }
      return null;
    },
    generateBundle(_outputOptions, bundle) {
      const source = sourceReader.get();
      const disabledLocaleFiles: OwnedFile[] = listModuleLocaleFiles(
        manifest,
        rootDir
      )
        .filter(row => !enabled.has(row.module))
        .map(row => ({
          rel: row.rel,
          path: row.path,
          absPath: row.absPath,
          module: row.module
        }));
      const forbidden = [
        ...collectDisabledFiles(manifest, rootDir, enabled),
        ...disabledLocaleFiles
      ];
      const moduleIds = Array.from(this.getModuleIds());
      const usages = findForbiddenModuleUsages({
        bundle,
        moduleIds,
        forbiddenFiles: forbidden,
        rootDir
      });
      if (usages.length > 0) {
        const detail = usages
          .map(
            item => `  - ${item.file}（模块 ${item.module}）← ${item.moduleId}`
          )
          .join("\n");
        this.error(
          `模块裁剪断言失败：构建产物包含禁用模块文件（preset=${resolution.preset}）：\n${detail}`
        );
      }
      writeBuildReport(env, { rootDir, manifest, resolution, source });
    }
  };
}
