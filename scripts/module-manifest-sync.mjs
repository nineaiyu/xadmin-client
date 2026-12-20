// 官方包清单（xadmin.json）前端声明解析与前端模块清单生成。
//
// 口径：后端官方 xadmin.json 是模块等级/依赖与前端贡献（views/api/i18n 归属）的唯一事实源；
// 前端 `src/modules/manifest.json` 由本脚本从官方清单派生（`--write`），并保留为构建期
// 输入。单仓检出缺少服务端目录时校验/生成均按跳过或明确报错处理。
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { format } from "prettier";

export const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

const FRONTEND_MODES = new Set(["bundled", "runtime"]);
const ASSEMBLIES = new Set([
  "core",
  "optional",
  "xadmin-apps",
  "demo-seed",
  "manual"
]);
const FRONTEND_KEYS = new Set([
  "package",
  "mode",
  "i18n",
  "contributions",
  "extensions"
]);
const FRONTEND_PACKAGE_RE = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const MODULE_FRONTEND_KEYS = new Set(["views", "api", "i18n"]);
const GLOB_RE = /^[A-Za-z0-9_./*?-]+$/;
const NAMESPACE_RE = /^[A-Za-z][A-Za-z0-9_]*$/;
const OWNERSHIP_KINDS = ["views", "api", "i18n"];

/** 解析服务端目录：优先入参 / XADMIN_SERVER_DIR，否则取同级 xadmin-server */
export function resolveOfficialServerDir(rootDir = DEFAULT_ROOT, options = {}) {
  const env = options.env ?? process.env;
  const configured = options.serverDir ?? env.XADMIN_SERVER_DIR;
  return configured
    ? path.resolve(rootDir, configured)
    : path.resolve(rootDir, "..", "xadmin-server");
}

/** 收集官方包清单路径：顶层 app 与 uv 工作区成员 packages/xadmin-<dist>/<app>/ */
function officialManifestEntries(serverDir) {
  const entries = [];
  for (const entry of readdirSync(serverDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const file = path.join(serverDir, entry.name, "xadmin.json");
    if (existsSync(file))
      entries.push({ file, rel: `${entry.name}/xadmin.json` });
  }
  const packagesDir = path.join(serverDir, "packages");
  if (!existsSync(packagesDir)) return entries;
  for (const pkg of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!pkg.isDirectory() || pkg.name.startsWith(".")) continue;
    const pkgDir = path.join(packagesDir, pkg.name);
    for (const app of readdirSync(pkgDir, { withFileTypes: true })) {
      if (!app.isDirectory()) continue;
      const file = path.join(pkgDir, app.name, "xadmin.json");
      if (existsSync(file)) {
        entries.push({
          file,
          rel: `packages/${pkg.name}/${app.name}/xadmin.json`
        });
      }
    }
  }
  return entries;
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stringList(raw, context, errors) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.some(item => typeof item !== "string")) {
    errors.push(`${context} 必须是字符串数组`);
    return [];
  }
  return raw.map(item => item.trim());
}

function safeRelativePath(value) {
  if (typeof value !== "string" || !value) return true;
  const normalized = value.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) return false;
  return !normalized.split("/").includes("..");
}

function validGlob(pattern) {
  return (
    GLOB_RE.test(pattern) &&
    !pattern.startsWith("/") &&
    !pattern.includes("..") &&
    !pattern.includes("//") &&
    !pattern.includes("***")
  );
}

/** 解析并校验单个官方包的 frontend 声明（package/mode/i18n/contributions/extensions） */
function normalizePackageFrontend(raw, rel, packageId, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${rel}: 包 ${packageId} 缺少 frontend 声明对象`);
    return {
      package: "",
      mode: "",
      i18n: "",
      contributions: "",
      extensions: ""
    };
  }
  for (const key of Object.keys(raw)) {
    if (!FRONTEND_KEYS.has(key)) {
      errors.push(`${rel}: 包 ${packageId} 的 frontend 包含未知字段：${key}`);
    }
  }
  const pkg = raw.package;
  if (pkg !== undefined && pkg !== null) {
    if (typeof pkg !== "string" || !pkg.trim()) {
      errors.push(
        `${rel}: 包 ${packageId} 的 frontend.package 若声明必须是非空字符串`
      );
    } else if (!FRONTEND_PACKAGE_RE.test(pkg.trim())) {
      errors.push(
        `${rel}: 包 ${packageId} 的 frontend.package 不合法：须为小写 npm 包名`
      );
    }
  }
  const mode = raw.mode;
  if (typeof mode !== "string" || !FRONTEND_MODES.has(mode)) {
    errors.push(
      `${rel}: 包 ${packageId} 的 frontend.mode 非法："${String(mode)}"（仅支持 bundled / runtime）`
    );
  }
  for (const key of ["i18n", "contributions", "extensions"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "string") {
      errors.push(`${rel}: 包 ${packageId} 的 frontend.${key} 必须是字符串`);
    }
  }
  for (const key of ["contributions", "extensions"]) {
    if (typeof raw[key] === "string" && !safeRelativePath(raw[key])) {
      errors.push(
        `${rel}: 包 ${packageId} 的 frontend.${key} 必须是安全的相对路径`
      );
    }
  }
  return {
    package: typeof pkg === "string" ? pkg.trim() : "",
    mode: typeof mode === "string" ? mode : "",
    i18n: typeof raw.i18n === "string" ? raw.i18n : "",
    contributions:
      typeof raw.contributions === "string" ? raw.contributions : "",
    extensions: typeof raw.extensions === "string" ? raw.extensions : ""
  };
}

/** 解析并校验模块的前端贡献声明（views/api glob 与独占 i18n 命名空间） */
function normalizeModuleFrontend(raw, rel, moduleId, errors) {
  if (raw === undefined || raw === null)
    return { views: [], api: [], i18n: [] };
  if (!isPlainObject(raw)) {
    errors.push(`${rel}: 模块 ${moduleId} 的 frontend 必须是对象`);
    return { views: [], api: [], i18n: [] };
  }
  for (const key of Object.keys(raw)) {
    if (!MODULE_FRONTEND_KEYS.has(key)) {
      errors.push(`${rel}: 模块 ${moduleId} 的 frontend 包含未知字段：${key}`);
    }
  }
  const views = stringList(
    raw.views,
    `${rel}: 模块 ${moduleId} 的 frontend.views`,
    errors
  );
  const api = stringList(
    raw.api,
    `${rel}: 模块 ${moduleId} 的 frontend.api`,
    errors
  );
  const i18n = stringList(
    raw.i18n,
    `${rel}: 模块 ${moduleId} 的 frontend.i18n`,
    errors
  );
  for (const [kind, patterns] of [
    ["views", views],
    ["api", api]
  ]) {
    for (const pattern of patterns) {
      if (!validGlob(pattern)) {
        errors.push(
          `${rel}: 模块 ${moduleId} 的 frontend.${kind} glob 非法："${pattern}"`
        );
      }
    }
  }
  for (const namespace of i18n) {
    if (!NAMESPACE_RE.test(namespace)) {
      errors.push(
        `${rel}: 模块 ${moduleId} 的 frontend.i18n 命名空间非法："${namespace}"`
      );
    }
  }
  return { views, api, i18n };
}

function parseOfficialModule(item, rel, index, seen, errors) {
  if (!isPlainObject(item) || typeof item.id !== "string") {
    errors.push(`${rel}: modules[${index}] 缺少 id`);
    return null;
  }
  if (seen.has(item.id)) {
    errors.push(
      `官方清单模块 id 重复：${item.id}（${seen.get(item.id)} 与 ${rel}）`
    );
    return null;
  }
  seen.set(item.id, rel);
  return {
    id: item.id,
    level: item.level,
    depends: Array.isArray(item.depends) ? [...item.depends].sort() : [],
    frontend: normalizeModuleFrontend(item.frontend, rel, item.id, errors),
    source: rel
  };
}

/** 解析全部官方清单（schemaVersion 2）：包级 frontend 与模块声明/前端贡献 */
export function loadOfficialPackages(serverDir, errors) {
  const packages = [];
  const sources = [];
  const packageNames = new Map();
  const moduleIds = new Map();
  for (const { file, rel } of officialManifestEntries(serverDir)) {
    let doc;
    try {
      doc = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      errors.push(`${rel}: JSON 解析失败：${String(error?.message ?? error)}`);
      continue;
    }
    if (doc?.schemaVersion !== 2) continue;
    sources.push(rel);
    const packageId = typeof doc.id === "string" ? doc.id : rel;
    const backend = isPlainObject(doc.backend) ? doc.backend : {};
    const assembly = backend.assembly;
    if (typeof assembly !== "string" || !ASSEMBLIES.has(assembly)) {
      errors.push(
        `${rel}: 包 ${packageId} 的 backend.assembly 非法：${String(assembly)}（可选值：${[...ASSEMBLIES].join(" / ")}）`
      );
    }
    const frontend = normalizePackageFrontend(
      doc.frontend,
      rel,
      packageId,
      errors
    );
    if (frontend.package) {
      const previous = packageNames.get(frontend.package);
      if (previous) {
        errors.push(
          `官方包前端包名重复：${frontend.package}（${previous} 与 ${rel}）`
        );
      }
      packageNames.set(frontend.package, rel);
    }
    const modules = [];
    const rawModules = Array.isArray(doc.modules) ? doc.modules : [];
    rawModules.forEach((item, index) => {
      const parsed = parseOfficialModule(item, rel, index, moduleIds, errors);
      if (parsed) modules.push(parsed);
    });
    packages.push({
      id: packageId,
      rel,
      assembly: typeof assembly === "string" ? assembly : "",
      frontend,
      modules
    });
  }
  return { packages, sources };
}

/** 由官方清单派生前端模块清单 DTO（模块与包按 id 排序，依赖排序，归属数组保持声明顺序） */
export function manifestFromOfficialPackages(packages) {
  const rows = packages
    .flatMap(pkg => pkg.modules)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const packageRows = [...packages].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  );
  const manifest = {
    schemaVersion: 1,
    packages: {},
    modules: [],
    ownership: { views: {}, api: {}, i18n: {} }
  };
  for (const pkg of packageRows) {
    manifest.packages[pkg.id] = {
      assembly: pkg.assembly,
      modules: pkg.modules.map(module => module.id).sort()
    };
  }
  for (const module of rows) {
    manifest.modules.push({
      id: module.id,
      level: module.level,
      depends: [...module.depends]
    });
    for (const kind of OWNERSHIP_KINDS) {
      const list = module.frontend[kind];
      if (list.length > 0) manifest.ownership[kind][module.id] = [...list];
    }
  }
  return manifest;
}

/** 校验服务端目录并生成前端模块清单 DTO（不写盘；供单测与 write 共用） */
export function buildModuleManifestFromOfficialAt(serverDir) {
  const errors = [];
  const empty = {
    skipped: false,
    reason: "",
    errors,
    manifest: null,
    packageCount: 0,
    moduleCount: 0,
    sources: []
  };
  if (!existsSync(serverDir) || !statSync(serverDir).isDirectory()) {
    return { ...empty, skipped: true, reason: `未找到服务端目录 ${serverDir}` };
  }
  const { packages, sources } = loadOfficialPackages(serverDir, errors);
  if (sources.length === 0) {
    return {
      ...empty,
      skipped: true,
      reason: `未找到官方清单 */xadmin.json（schemaVersion 2）：${serverDir}`
    };
  }
  const manifest = manifestFromOfficialPackages(packages);
  return {
    skipped: false,
    reason: "",
    errors,
    manifest,
    packageCount: packages.length,
    moduleCount: manifest.modules.length,
    sources
  };
}

/** 从服务端官方清单生成并写入 `src/modules/manifest.json`（经 prettier 规范化，保持 lint 绿） */
export async function writeModuleManifestFromOfficial(options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const serverDir = resolveOfficialServerDir(rootDir, options);
  const built = buildModuleManifestFromOfficialAt(serverDir);
  const base = {
    ok: false,
    skipped: built.skipped,
    reason: built.reason,
    errors: built.errors,
    manifest: built.manifest,
    moduleCount: built.moduleCount,
    sources: built.sources
  };
  if (built.skipped) {
    return { ...base, errors: [built.reason] };
  }
  if (built.errors.length > 0 || !built.manifest) {
    return { ...base, manifest: null };
  }
  const target = path.join(rootDir, "src", "modules", "manifest.json");
  const text = await format(JSON.stringify(built.manifest), {
    parser: "json",
    printWidth: 80
  });
  writeFileSync(target, text, "utf8");
  return { ...base, ok: true, target };
}
