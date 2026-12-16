// 模块清单门禁的扩展校验：模块语言包文件与顶层键、跨仓官方清单核对。
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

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

/** 解析服务端官方包清单（各 app 根目录或工作区包内 xadmin.json，schemaVersion 2）中的模块声明 */
function loadOfficialModules(serverDir, errors) {
  const official = new Map();
  const sources = [];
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
    const modules = Array.isArray(doc.modules) ? doc.modules : [];
    for (const item of modules) {
      if (!item || typeof item.id !== "string") {
        errors.push(`${rel}: modules 存在缺少 id 的条目`);
        continue;
      }
      if (official.has(item.id)) {
        errors.push(
          `官方清单模块 id 重复：${item.id}（${official.get(item.id).source} 与 ${rel}）`
        );
        continue;
      }
      official.set(item.id, {
        id: item.id,
        level: item.level,
        depends: Array.isArray(item.depends) ? [...item.depends].sort() : [],
        source: rel
      });
    }
  }
  return { official, sources };
}

/**
 * 跨仓校验：同工作区存在服务端官方包清单（各 app 根目录 xadmin.json）时核对
 * 前端模块的 id / level / depends 与官方清单一致；缺少服务端目录或清单时跳过（skipped=true）。
 */
export function validateOfficialModules(manifest, options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const env = options.env ?? process.env;
  const configured = options.serverDir ?? env.XADMIN_SERVER_DIR;
  const serverDir = configured
    ? path.resolve(rootDir, configured)
    : path.resolve(rootDir, "..", "xadmin-server");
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
      sources: []
    };
  }
  const { official, sources } = loadOfficialModules(serverDir, errors);
  if (sources.length === 0) {
    return {
      skipped: true,
      reason: `未找到官方清单 */xadmin.json（schemaVersion 2）：${serverDir}`,
      errors,
      moduleCount: 0,
      sources: []
    };
  }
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
  return {
    skipped: false,
    reason: "",
    errors,
    moduleCount: official.size,
    sources
  };
}
