#!/usr/bin/env node
// 前端模块清单解析库（构建期模块裁剪与清单门禁共用，仅依赖 yaml 解析语言包）。
//
// 口径：
// - `src/modules/manifest.json` 是前端模块等级 / 依赖 / 文件归属的唯一事实源；
// - 模块启用规则与后端保持一致：预设 core ⊂ standard ⊂ full，内核模块不可停用，
//   显式启用 / 停用后可依赖必须闭合；
// - `ownership.views` / `ownership.api` 是相对 `src/views` / `src/api` 的 glob；
//   同一文件不得归属多个模块，未命中的文件视为共享（始终打入产物）；
// - `ownership.i18n` 是模块独占词条的顶层命名空间，对应 `src/modules/<id>/locales`
//   下成对的 zh-CN / en 语言包。
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  findModuleLocaleFiles,
  listModuleLocaleFiles,
  validateI18nLocaleFiles,
  validateOfficialModules,
  validateOfficialModulesAt
} from "./module-manifest-checks.mjs";
import {
  buildModuleManifestFromOfficialAt,
  resolveOfficialServerDir,
  writeModuleManifestFromOfficial
} from "./module-manifest-sync.mjs";

export {
  buildModuleManifestFromOfficialAt,
  findModuleLocaleFiles,
  listModuleLocaleFiles,
  resolveOfficialServerDir,
  validateOfficialModules,
  validateOfficialModulesAt,
  writeModuleManifestFromOfficial
};

/** 前端仓库根目录（本文件位于 scripts/ 下） */
export const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

export const PRESETS = ["core", "standard", "full"];

const PRESET_LEVELS = {
  core: ["core"],
  standard: ["core", "standard"],
  full: ["core", "standard", "optional"]
};
const VALID_LEVELS = new Set(["core", "standard", "optional"]);
const MODULE_ID_RE = /^[a-z][a-z0-9_-]*$/;
const GLOB_RE = /^[A-Za-z0-9_./*?-]+$/;
const OWNERSHIP_KINDS = ["views", "api"];
const WALK_SKIP_DIRS = new Set([
  "node_modules",
  "__tests__",
  "dist",
  "coverage"
]);

/** 解析启用模块列表：与后端 `_as_tuple` 同口径（逗号或空白分隔） */
function parseModuleList(value) {
  if (typeof value !== "string") return [];
  const items = value
    .split(/[,\s]+/)
    .map(item => item.trim())
    .filter(Boolean);
  return [...new Set(items)];
}

/** 文件是否属于测试 / 类型声明等不参与裁剪判定的产物 */
function isSkippedFileName(name) {
  if (name.startsWith(".")) return true;
  if (name.endsWith(".d.ts")) return true;
  return /\.(spec|test)\.(ts|tsx|js|jsx|mjs|cjs|vue)$/.test(name);
}

/** 递归枚举目录下参与裁剪判定的文件（相对 base 的 POSIX 路径，排序稳定） */
function walkFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (WALK_SKIP_DIRS.has(entry.name)) continue;
      walkFiles(full, base, out);
    } else if (!isSkippedFileName(entry.name)) {
      out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
  return out;
}

/** 枚举 `src/views` 或 `src/api` 下的源码文件（相对该目录，排序稳定） */
export function listSourceFiles(rootDir, kind) {
  if (!OWNERSHIP_KINDS.includes(kind)) {
    throw new Error(`不支持的归属目录类型：${kind}`);
  }
  const base = path.join(rootDir, "src", kind);
  return walkFiles(base).sort();
}

/** 把 glob 转成正则：`**` 跨目录，`*` / `?` 不跨 `/` */
export function globToRegExp(pattern) {
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index];
    if (char === "*") {
      if (pattern[index + 1] === "*") {
        index += 1;
        if (pattern[index + 1] === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`^${source}$`);
}

/** 判断相对路径是否命中单个 glob */
export function matchGlob(relPath, pattern) {
  return globToRegExp(pattern).test(String(relPath));
}

/** 校验单条归属 glob 语法（相对路径、无越级、仅支持受限通配符） */
function validateGlobPattern(pattern) {
  if (typeof pattern !== "string" || !pattern) return "glob 必须是非空字符串";
  if (!GLOB_RE.test(pattern)) {
    return "glob 含不支持的字符（仅允许字母数字、_ - . / * ?）";
  }
  if (pattern.startsWith("/") || pattern.startsWith("..")) {
    return "glob 必须是相对 views/api 目录的路径";
  }
  if (pattern.includes("..") || pattern.includes("//")) {
    return "glob 不允许 .. 或连续斜杠";
  }
  if (pattern.includes("***")) return "glob 不允许连续三个星号";
  return null;
}

/** 读取前端模块清单（默认读仓库内 `src/modules/manifest.json`） */
export function loadManifest(rootDir = DEFAULT_ROOT) {
  const file = path.join(rootDir, "src", "modules", "manifest.json");
  return JSON.parse(readFileSync(file, "utf8"));
}

/** 校验模块声明：字段、id 唯一、level 合法、depends 指向已声明模块且无环 */
function validateModuleEntries(manifest, errors) {
  if (!Array.isArray(manifest.modules) || manifest.modules.length === 0) {
    errors.push("modules 必须是非空数组");
    return new Map();
  }
  const modulesById = new Map();
  manifest.modules.forEach((item, index) => {
    const label = `modules[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      errors.push(`${label} 必须是对象`);
      return;
    }
    const { id } = item;
    if (typeof id !== "string" || !MODULE_ID_RE.test(id)) {
      errors.push(`${label}.id 非法：${String(id)}`);
      return;
    }
    if (modulesById.has(id)) {
      errors.push(`模块 id 重复：${id}`);
      return;
    }
    if (!VALID_LEVELS.has(item.level)) {
      errors.push(`模块 ${id} 的 level 非法：${String(item.level)}`);
    }
    if (
      !Array.isArray(item.depends) ||
      item.depends.some(dep => typeof dep !== "string" || !dep)
    ) {
      errors.push(`模块 ${id} 的 depends 必须是字符串数组`);
    }
    modulesById.set(id, item);
  });
  for (const [id, item] of modulesById.entries()) {
    const depends = Array.isArray(item.depends) ? item.depends : [];
    for (const dep of depends) {
      if (dep === id) errors.push(`模块 ${id} 不能依赖自身`);
      else if (!modulesById.has(dep)) {
        errors.push(`模块 ${id} 依赖了未声明的模块：${dep}`);
      }
    }
  }
  const cycle = findDependencyCycle(modulesById);
  if (cycle) errors.push(`模块依赖存在环：${cycle.join(" → ")}`);
  return modulesById;
}

/** 深度优先找模块依赖环，返回环路径数组；无环返回 null */
function findDependencyCycle(modulesById) {
  const visited = new Set();
  const stack = [];
  const walk = id => {
    if (stack.includes(id)) return [...stack.slice(stack.indexOf(id)), id];
    if (visited.has(id)) return null;
    visited.add(id);
    stack.push(id);
    const depends = modulesById.get(id)?.depends ?? [];
    for (const dep of depends) {
      if (!modulesById.has(dep)) continue;
      const cycle = walk(dep);
      if (cycle) return cycle;
    }
    stack.pop();
    return null;
  };
  for (const id of modulesById.keys()) {
    const cycle = walk(id);
    if (cycle) return cycle;
  }
  return null;
}

const NAMESPACE_RE = /^[A-Za-z][A-Za-z0-9_]*$/;

/** 校验 i18n 命名空间归属：键为已声明模块、命名空间合法且不跨模块重复 */
function validateI18nOwnership(i18n, modulesById, errors) {
  if (!i18n || typeof i18n !== "object" || Array.isArray(i18n)) {
    errors.push("ownership.i18n 必须是对象");
    return;
  }
  const owners = new Map();
  for (const [moduleId, namespaces] of Object.entries(i18n)) {
    if (!modulesById.has(moduleId)) {
      errors.push(`ownership.i18n 引用了未声明模块：${moduleId}`);
      continue;
    }
    if (
      !Array.isArray(namespaces) ||
      namespaces.some(item => typeof item !== "string" || !item.trim())
    ) {
      errors.push(`ownership.i18n.${moduleId} 必须是非空字符串数组`);
      continue;
    }
    const seen = new Set();
    for (const namespace of namespaces) {
      if (!NAMESPACE_RE.test(namespace)) {
        errors.push(
          `ownership.i18n.${moduleId} 的命名空间非法："${namespace}"（仅允许字母数字下划线）`
        );
        continue;
      }
      if (seen.has(namespace)) {
        errors.push(
          `ownership.i18n.${moduleId} 重复声明命名空间："${namespace}"`
        );
        continue;
      }
      seen.add(namespace);
      if (owners.has(namespace) && owners.get(namespace) !== moduleId) {
        errors.push(
          `i18n 命名空间 "${namespace}" 同时归属 ${owners.get(namespace)} 与 ${moduleId}`
        );
      }
      owners.set(namespace, moduleId);
    }
  }
}

/** 校验 views/api 归属结构，并返回「文件 → 模块」检查所需配置 */
function validatePathOwnership(kind, rules, modulesById, errors) {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) {
    errors.push(`ownership.${kind} 必须是对象`);
    return [];
  }
  const entries = [];
  for (const [moduleId, patterns] of Object.entries(rules)) {
    if (!modulesById.has(moduleId)) {
      errors.push(`ownership.${kind} 引用了未声明模块：${moduleId}`);
      continue;
    }
    if (!Array.isArray(patterns)) {
      errors.push(`ownership.${kind}.${moduleId} 必须是 glob 数组`);
      continue;
    }
    for (const pattern of patterns) {
      const reason = validateGlobPattern(pattern);
      if (reason) {
        errors.push(
          `ownership.${kind}.${moduleId} 的 "${String(pattern)}" 非法：${reason}`
        );
      } else {
        entries.push({ moduleId, pattern });
      }
    }
  }
  return entries;
}

/** 基于磁盘文件核对：每个模式至少命中 1 个文件、同一文件不归属多个模块 */
function validateOwnershipFiles(rootDir, kind, entries, errors) {
  const files = listSourceFiles(rootDir, kind);
  const owners = new Map();
  for (const { moduleId, pattern } of entries) {
    const regex = globToRegExp(pattern);
    const matched = files.filter(file => regex.test(file));
    if (matched.length === 0) {
      errors.push(
        `ownership.${kind}.${moduleId} 的 glob "${pattern}" 未命中任何文件`
      );
      continue;
    }
    for (const file of matched) {
      const previous = owners.get(file);
      if (previous && previous !== moduleId) {
        errors.push(
          `ownership.${kind} 文件 "${file}" 同时命中模块 ${previous} 与 ${moduleId}`
        );
      } else {
        owners.set(file, moduleId);
      }
    }
  }
}

/**
 * 校验模块清单：结构、id 唯一、level 合法、depends 闭合无环、
 * ownership glob 合法且无重叠（默认同时按仓库文件核对命中与重叠）。
 */
export function validateManifest(manifest, options = {}) {
  const errors = [];
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const checkFiles = options.checkFiles ?? true;
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return { ok: false, errors: ["manifest 必须是 JSON 对象"] };
  }
  if (manifest.schemaVersion !== 1) {
    errors.push(
      `schemaVersion 必须为 1（当前：${String(manifest.schemaVersion)}）`
    );
  }
  const modulesById = validateModuleEntries(manifest, errors);
  const ownership = manifest.ownership;
  if (!ownership || typeof ownership !== "object" || Array.isArray(ownership)) {
    errors.push("ownership 必须是对象");
    return { ok: false, errors };
  }
  validateI18nOwnership(ownership.i18n, modulesById, errors);
  for (const kind of OWNERSHIP_KINDS) {
    const entries = validatePathOwnership(
      kind,
      ownership[kind],
      modulesById,
      errors
    );
    if (checkFiles) validateOwnershipFiles(rootDir, kind, entries, errors);
  }
  if (checkFiles) {
    validateI18nLocaleFiles(rootDir, manifest, modulesById, errors);
  }
  return { ok: errors.length === 0, errors };
}

/**
 * 解析启用模块集合：预设默认 full，支持 VITE_MODULE_ENABLE / VITE_MODULE_DISABLE。
 * 规则与后端模块解析一致：未知模块报错、内核模块不可停用、依赖必须闭合，非法即抛错。
 */
export function resolveEnabledModules(env = process.env, manifest) {
  const source = env ?? {};
  const preset = String(source.VITE_MODULE_PRESET || "full")
    .trim()
    .toLowerCase();
  if (!PRESETS.includes(preset)) {
    throw new Error(
      `VITE_MODULE_PRESET=${JSON.stringify(preset)} 无效，可选值：${PRESETS.join(", ")}`
    );
  }
  const manifestData = manifest ?? loadManifest();
  const modules = Array.isArray(manifestData.modules)
    ? manifestData.modules
    : [];
  const index = new Map(modules.map(item => [item.id, item]));
  const enable = parseModuleList(source.VITE_MODULE_ENABLE);
  const disable = parseModuleList(source.VITE_MODULE_DISABLE);
  const unknown = [...new Set([...enable, ...disable])]
    .filter(id => !index.has(id))
    .sort();
  if (unknown.length > 0) {
    throw new Error(
      `VITE_MODULE_ENABLE/VITE_MODULE_DISABLE 中存在未知模块：${unknown.join(", ")}；` +
        `可用模块：${[...index.keys()].sort().join(", ")}`
    );
  }
  const coreDisabled = disable
    .filter(id => index.get(id)?.level === "core")
    .sort();
  if (coreDisabled.length > 0) {
    throw new Error(`内核模块不可停用：${coreDisabled.join(", ")}`);
  }
  const allowedLevels = new Set(PRESET_LEVELS[preset]);
  const enabled = new Set(
    modules.filter(item => allowedLevels.has(item.level)).map(item => item.id)
  );
  enable.forEach(id => enabled.add(id));
  disable.forEach(id => enabled.delete(id));
  const missing = [];
  for (const id of [...enabled].sort()) {
    for (const dep of index.get(id)?.depends ?? []) {
      if (!enabled.has(dep)) missing.push(`${id}→${dep}`);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `模块依赖未满足（请同时开启被依赖模块，或关闭依赖方）：${missing.join("；")}`
    );
  }
  const allIds = [...index.keys()].sort();
  return {
    preset,
    enabled: allIds.filter(id => enabled.has(id)),
    disabled: allIds.filter(id => !enabled.has(id))
  };
}

/** 判定某个相对文件归属哪个模块；未命中任何归属规则返回 null（共享文件） */
export function ownerOfFile(kind, relPath, manifest) {
  if (!OWNERSHIP_KINDS.includes(kind)) return null;
  const rules = manifest?.ownership?.[kind] ?? {};
  const normalized = String(relPath).replace(/\\/g, "/").replace(/^\/+/, "");
  for (const [moduleId, patterns] of Object.entries(rules)) {
    if (!Array.isArray(patterns)) continue;
    if (patterns.some(pattern => matchGlob(normalized, pattern)))
      return moduleId;
  }
  return null;
}

/**
 * 列出磁盘上命中归属规则的源文件（views 或 api，可省略 kind 取两者）。
 * 返回项：rel（相对目录路径）、path（/src/... 展示路径）、absPath、module。
 */
export function listOwnedFiles(manifest, rootDir = DEFAULT_ROOT, kind) {
  const kinds = kind ? [kind] : OWNERSHIP_KINDS;
  const rows = [];
  for (const currentKind of kinds) {
    const files = listSourceFiles(rootDir, currentKind);
    for (const rel of files) {
      const moduleId = ownerOfFile(currentKind, rel, manifest);
      if (!moduleId) continue;
      const repoRel = `src/${currentKind}/${rel}`;
      rows.push({
        rel,
        path: `/${repoRel}`,
        absPath: path.join(rootDir, ...repoRel.split("/")),
        module: moduleId
      });
    }
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}

/** 收集被禁用模块归属的全部文件（views + api），按展示路径排序 */
export function collectDisabledFiles(manifest, rootDir, enabledIds) {
  const enabled =
    enabledIds instanceof Set ? enabledIds : new Set(enabledIds ?? []);
  return listOwnedFiles(manifest, rootDir).filter(
    item => !enabled.has(item.module)
  );
}
