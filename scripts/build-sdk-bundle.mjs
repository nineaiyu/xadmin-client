#!/usr/bin/env node
// `@xadmin-io/sdk` 自包含（bundle）构建脚本（可选增量模式，不改变默认 `build-sdk-package.mjs` 行为）。
//
// 与默认 `pnpm build:sdk` 的差异：
// - 默认模式把宿主耦合模块（`@/`、`@build/`）与裸模块一律外置，依赖宿主 import map；
// - 本脚本把宿主源码（`@/`、`@build/`、`@xadmin-io/sdk` 别名）打包进单文件 `index.js`，
//   仅外置共享运行时裸模块（`vue` / `vue-router` / `pinia` / `element-plus` /
//   `@element-plus/icons-vue` / `echarts` 及其它 `node_modules` 包名），产物不再残留
//   `@/` / `@build/` / 相对导入，可在无宿主别名的环境下加载（共享运行时仍需宿主提供）；
// - 输出默认落在 `packages/xadmin-sdk/dist-bundle/`，不覆盖既有 `dist/`；
// - 类型声明 `index.d.ts` 为自包含声明（由 `build-sdk-types.mjs` 生成）：不引用宿主
//   源码路径 / 宿主内部别名，仅依赖共享运行时 `vue` 的类型；插件 SDK 自身 API 精确
//   声明，宿主组件与复杂 props 按简化形态声明（精度边界见声明头部与 README）。
//
// 用法：
//   node scripts/build-sdk-bundle.mjs                     # 构建到 packages/xadmin-sdk/dist-bundle
//   node scripts/build-sdk-bundle.mjs --out-dir /tmp/sdk  # 指定输出目录
//   node scripts/build-sdk-bundle.mjs --json              # 仅输出 JSON 摘要
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vue from "@vitejs/plugin-vue";
import vueJsx from "@vitejs/plugin-vue-jsx";
import Icons from "unplugin-icons/vite";
import { parse as parseYaml } from "yaml";
import ts from "typescript";
import { build } from "vite";
import { modulePrunePlugin } from "../build/modulePrune.ts";
import {
  collectFacadeExports,
  validateManifest
} from "./build-sdk-package.mjs";
import {
  renderSelfContainedDeclaration,
  validateSelfContainedDeclaration
} from "./build-sdk-types.mjs";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const FACADE_PATH = path.join(CLIENT_ROOT, "src/sdk/plugin/index.ts");
const PACKAGE_DIR = path.join(CLIENT_ROOT, "packages/xadmin-sdk");
const DEFAULT_OUT_DIR = path.join(PACKAGE_DIR, "dist-bundle");

/** 宿主内部别名前缀：自包含模式下参与打包，不保留在产物中 */
const HOST_ALIAS_PREFIXES = ["@/", "@build/"];
const SDK_SELF_SPECIFIER = "@xadmin-io/sdk";
/** 宿主经 import map / 宿主实例提供的共享运行时（外置） */
export const SHARED_RUNTIME_EXTERNALS = Object.freeze([
  "vue",
  "vue-router",
  "pinia",
  "element-plus",
  "@element-plus/icons-vue",
  "echarts"
]);
/** 自包含产物体积上限（宿主组件 + 扩展运行时打包后实测约数 MB，留足余量） */
export const MAX_BUNDLE_BYTES = 8 * 1024 * 1024;
/** 产物必须覆盖的宿主门面关键运行时符号 */
const REQUIRED_EXPORTS = [
  "defineExtension",
  "loadRuntimeExtension",
  "invokeExtensionPoint"
];

/** 宿主 YAML 语言包 → JS 对象（与主构建 / vitest 的 yamlLoader 口径一致） */
const yamlLoader = {
  name: "xadmin-sdk-yaml-loader",
  transform(code, id) {
    if (!id.endsWith(".yaml") && !id.endsWith(".yml")) return;
    return {
      code: `export default ${JSON.stringify(parseYaml(code))}`,
      map: null
    };
  }
};

/** 虚拟模块（`virtual:` / `~icons/`）必须由插件解析，不能当裸模块外置 */
function isVirtualSpecifier(id) {
  return id.startsWith("virtual:") || id.startsWith("~icons/");
}

/** 样式文件说明符（含 node_modules 内的样式）：打包进单文件 style.css，避免运行时无法解析 */
function isStyleSpecifier(id) {
  const clean = id.split("?")[0];
  return /\.(css|scss|sass|less)$/.test(clean);
}

/** 仅外置共享运行时与其它裸模块；宿主别名、虚拟模块、样式与相对路径参与打包 */
export function isBundleExternalId(id) {
  if (isVirtualSpecifier(id)) return false;
  if (isStyleSpecifier(id)) return false;
  if (id === SDK_SELF_SPECIFIER) return false;
  if (HOST_ALIAS_PREFIXES.some(prefix => id.startsWith(prefix))) return false;
  if (id.startsWith("\0")) return false;
  if (id.startsWith(".") || id.startsWith("/")) return false;
  return true;
}

function resolveAlias() {
  return {
    "@xadmin-io/sdk": FACADE_PATH,
    "@": path.join(CLIENT_ROOT, "src"),
    "@build": path.join(CLIENT_ROOT, "build")
  };
}

function readHostVersion() {
  try {
    const pkg = JSON.parse(
      readFileSync(path.join(CLIENT_ROOT, "package.json"), "utf-8")
    );
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

/** 自包含类型声明：委托给 `build-sdk-types.mjs` 生成（不依赖宿主源码路径） */
export function renderBundleDeclaration() {
  return renderSelfContainedDeclaration();
}

/** 收集产物 JS 中的模块说明符与导出名 */
function inspectEsm(code, filePath) {
  const sourceFile = ts.createSourceFile(
    filePath,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  const specifiers = [];
  const exported = new Set();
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
          exported.add(element.name.text);
        }
      }
    }
    if (ts.isVariableStatement(statement)) {
      const flags = statement.modifiers ?? [];
      if (flags.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
        for (const decl of statement.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) exported.add(decl.name.text);
        }
      }
    }
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name &&
      (statement.modifiers ?? []).some(
        m => m.kind === ts.SyntaxKind.ExportKeyword
      )
    ) {
      exported.add(statement.name.text);
    }
  }
  // 动态 import 说明符同样纳入检查（内联后不应残留相对 / 别名导入）
  for (const match of code.matchAll(/import\(\s*["']([^"']+)["']\s*\)/g)) {
    specifiers.push(match[1]);
  }
  return {
    parseErrors: sourceFile.parseDiagnostics.length,
    specifiers,
    exported
  };
}

/** 校验自包含产物：无别名 / 相对残留、无 node_modules、导出面覆盖门面、体积上限 */
export function validateBundleArtifact(outDir, facadeExports) {
  const jsPath = path.join(outDir, "index.js");
  const dtsPath = path.join(outDir, "index.d.ts");
  const problems = [];
  if (!existsSync(jsPath)) return [`缺少产物 ${jsPath}`];
  const code = readFileSync(jsPath, "utf-8");
  const size = Buffer.byteLength(code, "utf-8");
  if (size > MAX_BUNDLE_BYTES) {
    problems.push(
      `index.js 超过自包含体积上限 ${MAX_BUNDLE_BYTES} 字节（实测 ${size} 字节）`
    );
  }
  const { parseErrors, specifiers, exported } = inspectEsm(code, jsPath);
  if (parseErrors > 0) problems.push("index.js 不是合法 ESM 语法");
  for (const specifier of specifiers) {
    if (
      specifier.startsWith(".") ||
      specifier.startsWith("/") ||
      HOST_ALIAS_PREFIXES.some(prefix => specifier.startsWith(prefix))
    ) {
      problems.push(`index.js 残留未打包导入：${specifier}`);
    }
    if (specifier === SDK_SELF_SPECIFIER) {
      problems.push(`index.js 残留自身导入：${specifier}`);
    }
  }
  if (code.includes("node_modules/")) {
    problems.push("index.js 出现 node_modules 路径（疑似误打包外部依赖）");
  }
  const missing = facadeExports.runtime.filter(name => !exported.has(name));
  if (missing.length > 0) {
    problems.push(`index.js 缺少门面运行时导出：${missing.join(", ")}`);
  }
  for (const key of REQUIRED_EXPORTS) {
    if (!exported.has(key)) problems.push(`index.js 缺少关键符号 ${key}`);
  }
  if (!existsSync(dtsPath)) {
    problems.push("缺少类型声明 index.d.ts");
  } else {
    const dts = readFileSync(dtsPath, "utf-8");
    problems.push(
      ...validateSelfContainedDeclaration(dts, facadeExports).map(
        problem => `index.d.ts：${problem}`
      )
    );
  }
  return problems;
}

/** 列出输出目录内的产物文件名（排序） */
function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort();
}

/** 执行自包含构建并返回摘要 */
export async function buildSdkBundle(options = {}) {
  const outDir = path.resolve(options.outDir ?? DEFAULT_OUT_DIR);
  const manifestProblems = validateManifest();
  if (manifestProblems.length > 0) {
    throw new Error(`包清单校验失败：\n  - ${manifestProblems.join("\n  - ")}`);
  }
  const facadeExports = collectFacadeExports();
  mkdirSync(outDir, { recursive: true });
  await build({
    configFile: false,
    root: CLIENT_ROOT,
    publicDir: false,
    logLevel: "warn",
    define: {
      __APP_INFO__: JSON.stringify({
        pkg: { name: "xadmin", version: readHostVersion() }
      }),
      __XADMIN_HOST_VERSION__: JSON.stringify(readHostVersion())
    },
    resolve: { alias: resolveAlias() },
    plugins: [
      modulePrunePlugin({ env: {} }),
      yamlLoader,
      vue(),
      vueJsx(),
      Icons({ compiler: "vue3", scale: 1 })
    ],
    build: {
      outDir,
      emptyOutDir: true,
      target: "es2022",
      sourcemap: false,
      cssCodeSplit: false,
      lib: {
        entry: FACADE_PATH,
        formats: ["es"],
        fileName: () => "index.js",
        cssFileName: "style"
      },
      rolldownOptions: {
        external: isBundleExternalId,
        output: { codeSplitting: false }
      }
    }
  });
  writeFileSync(
    path.join(outDir, "index.d.ts"),
    renderBundleDeclaration(),
    "utf-8"
  );
  const problems = validateBundleArtifact(outDir, facadeExports);
  if (problems.length > 0) {
    throw new Error(`SDK 自包含产物校验失败：\n  - ${problems.join("\n  - ")}`);
  }
  const files = listFiles(outDir);
  const size = Buffer.byteLength(
    readFileSync(path.join(outDir, "index.js"), "utf-8"),
    "utf-8"
  );
  return {
    ok: true,
    outDir,
    files,
    exports: facadeExports.runtime,
    size
  };
}

function parseArgs(argv) {
  const outIndex = argv.indexOf("--out-dir");
  const outDir = outIndex >= 0 ? argv[outIndex + 1] : DEFAULT_OUT_DIR;
  if (!outDir) throw new Error("--out-dir 缺少目录参数");
  return { outDir: path.resolve(outDir), json: argv.includes("--json") };
}

async function main(argv) {
  const options = parseArgs(argv);
  const summary = await buildSdkBundle({ outDir: options.outDir });
  if (options.json) {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }
  console.log(
    `[sdk-bundle] 构建完成：${path.relative(CLIENT_ROOT, summary.outDir)}/index.js（${summary.size} 字节，导出 ${summary.exports.length} 个）`
  );
  console.log(`[sdk-bundle] 产物文件：${summary.files.join(", ")}`);
  console.log(
    "[sdk-bundle] 说明：共享运行时（vue / vue-router / pinia / element-plus / echarts 等）仍外置；index.d.ts 为自包含声明（插件 API 精确、宿主组件简化，仅依赖 vue 类型）。"
  );
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
