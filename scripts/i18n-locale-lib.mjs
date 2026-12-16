// i18n 词条门禁的语言包解析与作用域校验库（宿主 / 扩展 / 模块共用）。
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 读取 YAML 并递归展开叶子：键 -> { type, value }（对象/数组取类型，不下钻） */
export function loadLocale(file) {
  let doc;
  try {
    doc = parseYaml(readFileSync(file, "utf-8"));
  } catch (error) {
    return { error, leaves: new Map(), topKeys: new Set() };
  }
  const leaves = new Map();
  const visit = (node, prefix) => {
    if (Array.isArray(node)) {
      leaves.set(prefix, { type: "array", value: node });
      return;
    }
    if (node !== null && typeof node === "object") {
      for (const [key, value] of Object.entries(node))
        visit(value, prefix ? `${prefix}.${key}` : key);
      return;
    }
    leaves.set(prefix, {
      type: node === null ? "null" : typeof node,
      value: node
    });
  };
  visit(doc ?? {}, "");
  const topKeys = new Set(
    doc && typeof doc === "object" && !Array.isArray(doc)
      ? Object.keys(doc)
      : []
  );
  return { leaves, topKeys };
}

/** 定位 locales 目录下的语言文件（支持 .yaml / .yml） */
function findLocaleFile(dir, base) {
  for (const ext of [".yaml", ".yml"]) {
    const file = join(dir, `${base}${ext}`);
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * 扫描并校验一组作用域词条（扩展 / 模块）：每项 zh/en 成对、可解析、
 * 顶层键不与宿主或其它作用域冲突、zh/en 顶层键与叶子键集合对称。
 * owners 为共享归属表（跨扩展/模块持续累加），返回叶子合并表与问题清单。
 */
export function loadScopedLocales(scope, owners) {
  const zhLeaves = new Map();
  const enLeaves = new Map();
  const violations = [];
  let count = 0;
  if (!existsSync(scope.dir)) {
    return { zhLeaves, enLeaves, violations, count };
  }
  const items = readdirSync(scope.dir, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith("."))
    .map(entry => entry.name)
    .sort();
  for (const name of items) {
    const localeDir = join(scope.dir, name, "locales");
    if (!existsSync(localeDir)) continue;
    count += 1;
    const scopeRel = `${scope.relPrefix}/${name}/locales`;
    const zhFile = findLocaleFile(localeDir, "zh-CN");
    const enFile = findLocaleFile(localeDir, "en");
    if (!zhFile || !enFile) {
      const missing = [!zhFile && "zh-CN", !enFile && "en"]
        .filter(Boolean)
        .join(" / ");
      violations.push(
        `${scope.label}词条必须成对: ${scopeRel}（缺 ${missing}，zh-CN 与 en 需同时提供）`
      );
    }
    const loaded = [];
    for (const [lang, file] of [
      ["zh", zhFile],
      ["en", enFile]
    ]) {
      if (!file) continue;
      const rel = relative(ROOT, file).split("\\").join("/");
      const result = loadLocale(file);
      if (result.error) {
        violations.push(
          `${scope.label}词条 YAML 解析失败（${rel}）：${String(result.error.message ?? result.error).split("\n")[0]}`
        );
        continue;
      }
      loaded.push({ lang, rel, result });
      const target = lang === "zh" ? zhLeaves : enLeaves;
      for (const [key, leaf] of result.leaves) {
        if (!target.has(key)) target.set(key, leaf);
      }
    }
    // 同一作用域的 zh/en 共享命名空间，先汇总顶层键再对账外部归属
    const topKeys = new Set();
    for (const item of loaded)
      for (const key of item.result.topKeys) topKeys.add(key);
    for (const key of topKeys) {
      const owner = owners.get(key);
      if (owner) {
        const source = loaded.find(item => item.result.topKeys.has(key));
        violations.push(
          `${scope.label}词条顶层键冲突: ${key} <- ${source?.rel ?? scopeRel}（与 ${owner} 重名）`
        );
      } else {
        owners.set(key, scopeRel);
      }
    }
    const zhLoaded = loaded.find(item => item.lang === "zh");
    const enLoaded = loaded.find(item => item.lang === "en");
    if (zhLoaded && enLoaded) {
      const onlyZhTop = [...zhLoaded.result.topKeys].filter(
        key => !enLoaded.result.topKeys.has(key)
      );
      const onlyEnTop = [...enLoaded.result.topKeys].filter(
        key => !zhLoaded.result.topKeys.has(key)
      );
      if (onlyZhTop.length > 0 || onlyEnTop.length > 0) {
        violations.push(
          `${scope.label}词条顶层键不对称: ${scopeRel}（仅 zh [${onlyZhTop.join(", ")}] / 仅 en [${onlyEnTop.join(", ")}]）`
        );
      }
      const onlyZh = [...zhLoaded.result.leaves.keys()]
        .filter(key => !enLoaded.result.leaves.has(key))
        .sort();
      const onlyEn = [...enLoaded.result.leaves.keys()]
        .filter(key => !zhLoaded.result.leaves.has(key))
        .sort();
      for (const key of onlyZh)
        violations.push(`仅 zh 存在: ${key}（${scopeRel}/zh-CN）`);
      for (const key of onlyEn)
        violations.push(`仅 en 存在: ${key}（${scopeRel}/en）`);
    }
  }
  return { zhLeaves, enLeaves, violations, count };
}
