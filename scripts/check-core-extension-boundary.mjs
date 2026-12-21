#!/usr/bin/env node
// 核心边界门禁：宿主核心源码不得静态依赖 src/extensions/** 插件源码。
//
// 背景：官方功能前端已迁为 src/extensions/<ext>/ 源码插件，核心壳通过后端菜单
// 动态解析页面、通过共享契约（src/api/**）消费后端能力。若宿主核心源码静态
// import 插件目录，最小核心源码导出或卸载插件后会直接构建失败，插件也不再
// 可独立安装/移除。
//
// 规则：
//   - 扫描 src/**，跳过 src/extensions/** 与测试文件（__tests__ / tests / *.spec / *.test）；
//   - 提取静态 import / export ... from / 副作用 import / 动态 import("literal")
//     与 require("literal") 的说明符；
//   - 解析 @/、/src/、相对路径后命中 src/extensions/** 即失败；
//   - 测试文件与扩展自身不受此门禁约束；i18n 的 import.meta.glob 字符串不在此列。
//
// 用法：
//   node scripts/check-core-extension-boundary.mjs             # 门禁（CI 用）
//   node scripts/check-core-extension-boundary.mjs --report    # 仅报告，恒不失败
//   node scripts/check-core-extension-boundary.mjs --root DIR  # 指定项目根（测试用）
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const SCAN_EXTS = new Set([".ts", ".tsx", ".vue", ".js", ".jsx", ".mjs"]);
const SKIP_DIRS = new Set(["node_modules", "dist", "coverage", ".git"]);

const IMPORT_FROM_RE =
  /(?:^|\n)[ \t]*(?:import|export)\s+([A-Za-z0-9_$*{},\s]*?)\s*from\s*["']([^"']+)["']/g;
const SIDE_EFFECT_RE = /(?:^|\n)[ \t]*import\s*["']([^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
const REQUIRE_RE = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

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

function scriptChunks(file, raw) {
  if (!file.endsWith(".vue")) return [{ code: raw, lineOffset: 0 }];
  const chunks = [];
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
  let match;
  while ((match = re.exec(raw)) !== null) {
    const contentStart = match.index + match[0].indexOf(">") + 1;
    const lineOffset = raw.slice(0, contentStart).split("\n").length - 1;
    chunks.push({ code: match[1], lineOffset });
  }
  return chunks;
}

function lineOf(code, index) {
  return code.slice(0, index).split("\n").length;
}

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
    for (const [re, groupIndex] of [
      [IMPORT_FROM_RE, 2],
      [SIDE_EFFECT_RE, 1],
      [DYNAMIC_IMPORT_RE, 1],
      [REQUIRE_RE, 1]
    ]) {
      re.lastIndex = 0;
      let match;
      while ((match = re.exec(code)) !== null) {
        push(match, match[groupIndex]);
      }
    }
  }
  return found;
}

function isTestFile(rel) {
  const parts = rel.split("/");
  if (parts.some(part => part === "__tests__" || part === "tests")) return true;
  return /\.(?:spec|test)\.(?:[cm]?[jt]sx?)$/.test(parts[parts.length - 1]);
}

function resolveImport(file, specifier, root) {
  if (specifier.startsWith("@/")) {
    return path.join(root, "src", specifier.slice(2));
  }
  if (specifier.startsWith("/src/")) {
    return path.join(root, "src", specifier.slice(5));
  }
  if (specifier.startsWith("./") || specifier.startsWith("../")) {
    return path.resolve(path.dirname(file), specifier);
  }
  if (specifier.startsWith("/")) return path.resolve(root, specifier.slice(1));
  return null;
}

function isInsideExtensions(target, root) {
  const extensionsRoot = path.join(root, "src", "extensions");
  const rel = path.relative(extensionsRoot, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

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

function parseRoot(argv) {
  const index = argv.indexOf("--root");
  if (index >= 0 && argv[index + 1]) return path.resolve(argv[index + 1]);
  return DEFAULT_ROOT;
}

const REPORT = process.argv.includes("--report");
const ROOT = parseRoot(process.argv.slice(2));
const SRC_ROOT = path.join(ROOT, "src");
const EXTENSIONS_ROOT = path.join(SRC_ROOT, "extensions");

const files = walk(SRC_ROOT).filter(file => {
  if (file === EXTENSIONS_ROOT || file.startsWith(EXTENSIONS_ROOT + path.sep)) {
    return false;
  }
  const rel = path.relative(SRC_ROOT, file).split(path.sep).join("/");
  return !isTestFile(rel);
});

const violations = [];
for (const file of files) {
  const raw = readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  for (const { specifier, line } of collectSpecifiers(file, raw)) {
    const resolved = resolveImport(file, specifier, ROOT);
    if (resolved && isInsideExtensions(resolved, ROOT)) {
      violations.push({ rel, line, specifier });
    }
  }
}

if (violations.length === 0) {
  console.log(
    `[ok] 核心边界门禁通过：扫描 ${files.length} 个核心文件，未发现静态依赖 src/extensions。`
  );
  process.exit(0);
}

console.error(
  `[core-boundary] 发现 ${violations.length} 处核心源码对插件源码的静态依赖：`
);
for (const item of violations) {
  console.error(`  - ${item.rel}:${item.line} -> ${item.specifier}`);
}
console.error(
  "  修复方式：核心仅依赖共享契约（src/api/**、src/components/**），插件页面由菜单动态解析；必要逻辑下沉为契约或扩展贡献。"
);
process.exit(REPORT ? 0 : 1);
