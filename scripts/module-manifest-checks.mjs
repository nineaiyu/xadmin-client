// 模块清单门禁的扩展校验：模块语言包文件与顶层键、跨仓官方清单核对。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import {
  loadOfficialPackages,
  resolveOfficialServerDir
} from "./module-manifest-sync.mjs";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const LOCALE_NAMES = { zh: "zh-CN", en: "en" };
const LOCALE_EXTENSIONS = [".yaml", ".yml"];

/** 定位某模块 locales 目录下的语言文件（支持 .yaml / .yml） */
export function findModuleLocaleFiles(rootDir, moduleId) {
  const dir = path.join(rootDir, "src", "modules", moduleId, "locales");
  const find = base => {
    for (const ext of LOCALE_EXTENSIONS) {
      const file = path.join(dir, `${base}${ext}`);
      if (existsSync(file)) return file;
    }
    return null;
  };
  const zh = find(LOCALE_NAMES.zh);
  const en = find(LOCALE_NAMES.en);
  return { dir, zh, en, exists: existsSync(dir) };
}

/** 读取语言包顶层键；解析失败返回 error（供门禁输出文件与原因） */
function readLocaleTopKeys(file) {
  try {
    const doc = parseYaml(readFileSync(file, "utf8"));
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      return { topKeys: [], error: "顶层必须是键值映射" };
    }
    return { topKeys: Object.keys(doc), error: null };
  } catch (error) {
    return { topKeys: [], error: String(error?.message ?? error) };
  }
}

/** 校验模块语言包文件存在、可解析，且顶层键与 ownership.i18n 完全一致 */
export function validateI18nLocaleFiles(
  rootDir,
  manifest,
  modulesById,
  errors
) {
  const i18n = manifest.ownership?.i18n ?? {};
  const declared = new Map();
  for (const [moduleId, namespaces] of Object.entries(i18n)) {
    if (!modulesById.has(moduleId) || !Array.isArray(namespaces)) continue;
    declared.set(moduleId, namespaces);
    const files = findModuleLocaleFiles(rootDir, moduleId);
    for (const [lang, file] of [
      ["zh-CN", files.zh],
      ["en", files.en]
    ]) {
      const rel = `src/modules/${moduleId}/locales/${lang}.yaml`;
      if (!file) {
        errors.push(
          `${moduleId}: 缺少模块语言包 ${rel}（期望顶层键 ${namespaces.join(", ") || "无"}）`
        );
        continue;
      }
      const { topKeys, error } = readLocaleTopKeys(file);
      if (error) {
        errors.push(`${rel}: YAML 解析失败：${error.split("\n")[0]}`);
        continue;
      }
      const missing = namespaces.filter(key => !topKeys.includes(key));
      const extra = topKeys.filter(key => !namespaces.includes(key));
      if (missing.length > 0 || extra.length > 0) {
        errors.push(
          `${rel}: 顶层键与 ownership.i18n.${moduleId} 不一致（缺少 [${missing.join(", ")}] / 多出 [${extra.join(", ")}]）`
        );
      }
    }
  }
  const modulesDir = path.join(rootDir, "src", "modules");
  if (!existsSync(modulesDir)) return;
  for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const moduleId = entry.name;
    if (!modulesById.has(moduleId)) {
      errors.push(`src/modules/${moduleId}: 目录不是已声明模块`);
      continue;
    }
    const files = findModuleLocaleFiles(rootDir, moduleId);
    if (!files.exists) continue;
    if (!declared.has(moduleId) || declared.get(moduleId).length === 0) {
      errors.push(
        `src/modules/${moduleId}/locales: 存在语言包目录但 ownership.i18n 未声明命名空间`
      );
    }
  }
}

/** 列出 ownership.i18n 声明模块的语言包文件（每语言一个条目） */
export function listModuleLocaleFiles(manifest, rootDir = DEFAULT_ROOT) {
  const rows = [];
  const i18n = manifest?.ownership?.i18n ?? {};
  for (const moduleId of Object.keys(i18n).sort()) {
    const files = findModuleLocaleFiles(rootDir, moduleId);
    for (const [lang, file, base] of [
      ["zh", files.zh, LOCALE_NAMES.zh],
      ["en", files.en, LOCALE_NAMES.en]
    ]) {
      if (!file) continue;
      const rel = `src/modules/${moduleId}/locales/${base}${path.extname(file)}`;
      rows.push({
        module: moduleId,
        lang,
        rel,
        path: `/${rel}`,
        absPath: file
      });
    }
  }
  return rows;
}

/** 官方包模块 → 期望的 ownership 映射（views/api/i18n 仅收录非空声明） */
function expectedOwnership(packages) {
  const expected = { views: {}, api: {}, i18n: {} };
  const modules = new Map();
  for (const pkg of packages) {
    for (const module of pkg.modules) modules.set(module.id, module);
  }
  for (const module of modules.values()) {
    for (const kind of ["views", "api", "i18n"]) {
      const values = module.frontend[kind];
      if (values.length > 0) expected[kind][module.id] = [...values];
    }
  }
  return { expected, modules };
}

function validateOwnershipEntry(kind, id, actual, wanted, errors) {
  if (!wanted && actual === undefined) return;
  if (!wanted && actual !== undefined) {
    errors.push(`ownership.${kind}.${id}: 官方清单未声明该模块前端归属`);
    return;
  }
  if (wanted && actual === undefined) {
    errors.push(
      `ownership.${kind}.${id}: 前端清单缺少官方声明的归属 [${wanted.join(", ")}]`
    );
    return;
  }
  const normalized = Array.isArray(actual) ? actual : [];
  if (
    normalized.length !== wanted.length ||
    normalized.some((value, index) => value !== wanted[index])
  ) {
    errors.push(
      `ownership.${kind}.${id} 与官方清单不一致（前端 [${normalized.join(", ")}] / 官方 [${wanted.join(", ")}]）`
    );
  }
}

/** 核对前端清单 ownership（views/api/i18n）与官方清单模块前端贡献声明 */
function validateOfficialOwnership(manifest, expected, errors) {
  for (const kind of ["views", "api", "i18n"]) {
    const actualRaw = manifest?.ownership?.[kind];
    const actual =
      actualRaw && typeof actualRaw === "object" && !Array.isArray(actualRaw)
        ? actualRaw
        : {};
    const wantedMap = expected[kind];
    const ids = new Set([...Object.keys(wantedMap), ...Object.keys(actual)]);
    for (const id of [...ids].sort()) {
      validateOwnershipEntry(kind, id, actual[id], wantedMap[id], errors);
    }
  }
}

/**
 * 跨仓校验：同工作区存在服务端官方包清单（各 app 根目录 xadmin.json）时核对
 * 前端模块的 id / level / depends、ownership 归属与官方 frontend 声明一致；
 * 缺少服务端目录或清单时跳过（skipped=true）。
 */
export function validateOfficialModules(manifest, options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const serverDir = resolveOfficialServerDir(rootDir, options);
  return validateOfficialModulesAt(manifest, serverDir);
}

/** 指定服务端目录执行跨仓核对（便于单测直接传入临时目录） */
export function validateOfficialModulesAt(manifest, serverDir) {
  const errors = [];
  if (!existsSync(serverDir) || !statSync(serverDir).isDirectory()) {
    return {
      skipped: true,
      reason: `未找到服务端目录 ${serverDir}`,
      errors,
      moduleCount: 0,
      packageCount: 0,
      sources: []
    };
  }
  const { packages, sources } = loadOfficialPackages(serverDir, errors);
  if (sources.length === 0) {
    return {
      skipped: true,
      reason: `未找到官方清单 */xadmin.json（schemaVersion 2）：${serverDir}`,
      errors,
      moduleCount: 0,
      packageCount: 0,
      sources: []
    };
  }
  const { expected, modules: official } = expectedOwnership(packages);
  const frontend = new Map(
    (Array.isArray(manifest?.modules) ? manifest.modules : [])
      .filter(item => item && typeof item.id === "string")
      .map(item => [item.id, item])
  );
  for (const [id, item] of official) {
    const local = frontend.get(id);
    if (!local) {
      errors.push(`模块 ${id}: 前端清单缺少官方模块（${item.source}）`);
      continue;
    }
    if (local.level !== item.level) {
      errors.push(
        `模块 ${id}: level 不一致（前端 ${String(local.level)} / 官方 ${String(item.level)}）`
      );
    }
    const localDepends = Array.isArray(local.depends)
      ? [...local.depends].sort()
      : [];
    if (
      localDepends.length !== item.depends.length ||
      localDepends.some((dep, index) => dep !== item.depends[index])
    ) {
      errors.push(
        `模块 ${id}: depends 不一致（前端 [${localDepends.join(", ")}] / 官方 [${item.depends.join(", ")}]）`
      );
    }
  }
  for (const id of frontend.keys()) {
    if (!official.has(id)) {
      errors.push(
        `模块 ${id}: 官方清单中没有对应模块（请核对官方 xadmin.json）`
      );
    }
  }
  validateOfficialOwnership(manifest, expected, errors);
  return {
    skipped: false,
    reason: "",
    errors,
    moduleCount: official.size,
    packageCount: packages.length,
    sources
  };
}
