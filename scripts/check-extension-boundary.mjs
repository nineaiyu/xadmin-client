#!/usr/bin/env node
// 扩展边界门禁：二开 / 插件页面（src/extensions/**）只能依赖稳定门面与白名单。
//
// 目的：扩展目录是「宿主之外」的二开页面区，若允许穿透内部实现路径
// （@/components/*、@/views/*、@/store/* 等）或跨扩展互相引用，宿主重构会直接
// 把插件打碎、并且插件之间会形成隐式耦合。本门禁把依赖面收口到三类：
//
//   1. 同扩展相对路径（./ ../ 解析后必须仍位于同一扩展根 src/extensions/<ext>/ 内）；
//   2. 稳定 SDK 门面 @xadmin-io/sdk（兼容别名 @/sdk/plugin；精确匹配，不允许其子路径与其它 @/...）；
//   3. 共享运行时白名单：与宿主 import map / CLI 外置清单同源
//      （packages/xadmin-cli/src/runtime-shared.json，现为 vue / vue-router / pinia /
//      element-plus / @element-plus/icons-vue / echarts）。
//
// 扫描面：src/extensions/**/*.{ts,tsx,vue,js,jsx}；.vue 只取 <script> 块（保留原行号），
// 剥离注释后提取静态 import ... from / export ... from / 副作用 import / 动态
// import("literal") 的说明符。
//
// 用法：
//   node scripts/check-extension-boundary.mjs            # 门禁（CI 用）
//   node scripts/check-extension-boundary.mjs --report   # 仅报告，恒不失败
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ALLOWED_EXTENSION_PACKAGES,
  SDK_FACADE_SPECIFIER
} from "./lib/extension-boundary-allowlist.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXTENSIONS_ROOT = path.join(ROOT, "src", "extensions");
const SCAN_EXTS = new Set([".ts", ".tsx", ".vue", ".js", ".jsx"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git"]);
const SDK_FACADES = new Set(["@/sdk/plugin", SDK_FACADE_SPECIFIER]);
const SDK_FACADE_TEXT = "@xadmin-io/sdk（兼容别名 @/sdk/plugin）";
const ALLOWED_PACKAGES = new Set(ALLOWED_EXTENSION_PACKAGES);
const ALLOWED_PACKAGES_TEXT = [...ALLOWED_PACKAGES].join(" / ");

function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (SCAN_EXTS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out;
}

/** 剥离注释但保留换行与字符偏移（行号不漂移）；字符串 / 模板字面量原样保留 */
function stripComments(code) {
  let out = "";
  let i = 0;
  const len = code.length;
  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === "/" && next === "/") {
      while (i < len && code[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < len) {
        const cur = code[i];
        out += cur;
        i++;
        if (cur === "\\" && i < len) {
          out += code[i];
          i++;
          continue;
        }
        if (cur === quote) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** 取待分析脚本块：.vue 只取 <script> 块并记录其在原文件中的行偏移 */
function scriptChunks(file, raw) {
  if (!file.endsWith(".vue")) return [{ code: raw, lineOffset: 0 }];
  const chunks = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    const contentStart = m.index + m[0].indexOf(">") + 1;
    const lineOffset = raw.slice(0, contentStart).split("\n").length - 1;
    chunks.push({ code: m[1], lineOffset });
  }
  return chunks;
}

const IMPORT_FROM_RE =
  /(?:^|\n)[ \t]*(?:import|export)\s+([A-Za-z0-9_$*{},\s]*?)\s*from\s*["']([^"']+)["']/g;
const SIDE_EFFECT_RE = /(?:^|\n)[ \t]*import\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

function lineOf(code, index) {
  return code.slice(0, index).split("\n").length;
}

/** 提取一个文件的全部导入说明符（含原文件行号） */
function collectSpecifiers(file, raw) {
  const found = [];
  for (const { code: chunk, lineOffset } of scriptChunks(file, raw)) {
    const code = stripComments(chunk);
    const push = (match, group) => {
      const specIndex = match.index + match[0].lastIndexOf(group);
      found.push({
        specifier: group,
        line: lineOffset + lineOf(code, specIndex)
      });
    };
    let m;
    IMPORT_FROM_RE.lastIndex = 0;
    while ((m = IMPORT_FROM_RE.exec(code)) !== null) push(m, m[2]);
    SIDE_EFFECT_RE.lastIndex = 0;
    while ((m = SIDE_EFFECT_RE.exec(code)) !== null) push(m, m[1]);
    DYNAMIC_IMPORT_RE.lastIndex = 0;
    while ((m = DYNAMIC_IMPORT_RE.exec(code)) !== null) push(m, m[1]);
  }
  return found;
}

/** 文件所属的扩展根目录：src/extensions/<ext>/ */
function extensionRootOf(file) {
  const rel = path.relative(EXTENSIONS_ROOT, file);
  const segments = rel.split(path.sep);
  return segments.length > 1
    ? path.join(EXTENSIONS_ROOT, segments[0])
    : EXTENSIONS_ROOT;
}

/** 判定一条说明符是否越界；合法返回 null，违规返回中文原因 */
function classify(specifier, file, extRoot) {
  if (SDK_FACADES.has(specifier)) return null;
  if (specifier.startsWith("@/")) {
    return `仅允许从 ${SDK_FACADE_TEXT} 门面导入，禁止依赖内部实现路径`;
  }
  if (specifier.startsWith("/") || /^[A-Za-z]:[\\/]/.test(specifier)) {
    return "禁止绝对路径导入";
  }
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    const resolved = path.resolve(path.dirname(file), specifier);
    if (resolved === extRoot || resolved.startsWith(extRoot + path.sep)) {
      return null;
    }
    return `跨扩展 / 越出扩展根目录（${path.relative(ROOT, extRoot).split(path.sep).join("/")}）`;
  }
  if (ALLOWED_PACKAGES.has(specifier)) return null;
  return `不在共享依赖白名单（${ALLOWED_PACKAGES_TEXT}）`;
}

const REPORT = process.argv.includes("--report");
const files = walk(EXTENSIONS_ROOT);
const violations = [];

/** 官方 bundled 源码插件在扩展根放置标记文件后允许宿主内部导入（编译期受信源码）。 */
function allowsHostImports(extRoot) {
  try {
    const raw = readFileSync(
      path.join(extRoot, ".xadmin-source-plugin.json"),
      "utf8"
    );
    const parsed = JSON.parse(raw);
    return parsed?.hostImports === true;
  } catch {
    return false;
  }
}

for (const file of files) {
  const raw = readFileSync(file, "utf8");
  const extRoot = extensionRootOf(file);
  if (allowsHostImports(extRoot)) continue;
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  for (const { specifier, line } of collectSpecifiers(file, raw)) {
    const reason = classify(specifier, file, extRoot);
    if (reason !== null) {
      violations.push({ rel, line, specifier, reason });
    }
  }
}

if (violations.length === 0) {
  console.log(
    `[ok] 扩展边界门禁通过：扫描 ${files.length} 个扩展文件，未发现越界导入。`
  );
  process.exit(0);
}

for (const { rel, line, specifier, reason } of violations) {
  console.log(`${rel}:${line}: 不允许的导入 "${specifier}"（${reason}）`);
}

if (REPORT) {
  console.log(
    `\n共 ${violations.length} 处越界导入（--report 仅报告，不判失败）。`
  );
  process.exit(0);
}

console.error(
  `\n扩展边界门禁失败：共 ${violations.length} 处越界导入。` +
    `扩展只能从 ${SDK_FACADE_TEXT}、同扩展相对路径与白名单共享依赖（${ALLOWED_PACKAGES_TEXT}）导入。`
);
process.exit(1);
