#!/usr/bin/env node
// `@xadmin-io/sdk` 独立分发包构建 / 校验脚本。
//
// 目标：从宿主稳定门面 `src/sdk/plugin/index.ts` 的公开导出面生成独立包入口
// `packages/xadmin-sdk/src/index.ts`，并构建宿主内旧产物 `dist/index.js`（ESM）+
// `dist/index.d.ts`：
// - 导出名与宿主门面 `@xadmin-io/sdk` / `@/sdk/plugin` 完全一致（只再导出、不复制实现）；
// - 宿主耦合模块（`@/...`）与共享运行时（`vue` 等裸模块）一律外置，不把 Vue / Element /
//   宿主业务代码打进包体；
// - 发布包默认入口 `"."` 与兼容别名 `"./bundle"` 均指向自包含产物 `dist-bundle/`
//   （由 `build-sdk-bundle.mjs` 产出）；`dist/` 仅保留为宿主内构建 / 测试使用的旧产物，
//   仍随包发布并被 verify-sdk-package 要求存在；
// - `--check` 校验包清单（默认入口 / `./bundle` 别名 / types / files）与生成入口是否同步
//   （不写文件）；默认构建到包内 `dist/`，可用 `--out-dir <目录>` 输出到临时目录。
//
// 用法：
//   node scripts/build-sdk-package.mjs            # 生成入口并构建到 packages/xadmin-sdk/dist
//   node scripts/build-sdk-package.mjs --check    # 校验清单与入口同步（门禁 / 单测）
//   node scripts/build-sdk-package.mjs --out-dir /tmp/sdk-dist
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { build } from "vite";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const FACADE_PATH = path.join(CLIENT_ROOT, "src/sdk/plugin/index.ts");
const PACKAGE_DIR = path.join(CLIENT_ROOT, "packages/xadmin-sdk");
const PACKAGE_JSON_PATH = path.join(PACKAGE_DIR, "package.json");
const SOURCE_ENTRY_PATH = path.join(PACKAGE_DIR, "src/index.ts");
const DEFAULT_OUT_DIR = path.join(PACKAGE_DIR, "dist");
const FACADE_IMPORT = "../../../src/sdk/plugin/index";

const EXPECTED_MANIFEST = {
  name: "@xadmin-io/sdk",
  type: "module",
  sideEffects: false,
  main: "./dist-bundle/index.js",
  module: "./dist-bundle/index.js",
  types: "./dist-bundle/index.d.ts",
  import: "./dist-bundle/index.js"
};

/** 包版本必须是合法 semver（随发版 bump，不在脚本里写死） */
const SEMVER_PATTERN =
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/** 宿主耦合模块前缀：构建时外置，由宿主（或宿主 import map）提供实现 */
const HOST_EXTERNAL_PREFIXES = ["@/", "@build/"];

/** 按宿主门面导出语句收集运行时导出名与类型导出名（保持源码顺序） */
export function collectFacadeExports(facadePath = FACADE_PATH) {
  const source = ts.createSourceFile(
    facadePath,
    readFileSync(facadePath, "utf-8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
  const runtime = [];
  const types = [];
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement)) continue;
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause)) {
      throw new Error(
        "宿主门面存在无法静态枚举的导出语句（export *），请改为显式命名导出"
      );
    }
    for (const element of statement.exportClause.elements) {
      const exported = element.name.text;
      if (statement.isTypeOnly || element.isTypeOnly) types.push(exported);
      else runtime.push(exported);
    }
  }
  return { runtime, types };
}

function renderExportList(names) {
  const lines = [];
  names.forEach((name, index) => {
    const suffix = index === names.length - 1 ? "" : ",";
    lines.push(`  ${name}${suffix}`);
  });
  return lines;
}

/** 生成独立包入口源码（显式导出面，保持与宿主门面一致） */
export function renderEntrySource({ runtime, types }) {
  const lines = [
    "/**",
    " * 独立分发入口（由 `xadmin-client/scripts/build-sdk-package.mjs` 按宿主稳定门面",
    " * `src/sdk/plugin/index.ts` 的公开导出面生成，请勿手工编辑）。",
    " *",
    " * 导出面与宿主 `@xadmin-io/sdk` / `@/sdk/plugin` 一致：只做同源再导出，不复制实现。",
    " */",
    "",
    "export {",
    ...renderExportList(runtime),
    `} from "${FACADE_IMPORT}";`,
    "",
    "export type {",
    ...renderExportList(types),
    `} from "${FACADE_IMPORT}";`,
    ""
  ];
  return lines.join("\n");
}

/** 生成类型声明（与入口同源的显式导出声明，含全部关键符号名） */
export function renderDeclaration({ runtime, types }) {
  const lines = [
    "// 独立分发类型声明（由 `xadmin-client/scripts/build-sdk-package.mjs` 按宿主稳定门面",
    "// `src/sdk/plugin/index.ts` 的公开导出面生成，请勿手工编辑）。",
    "",
    "export {",
    ...renderExportList(runtime),
    `} from "${FACADE_IMPORT}";`,
    "",
    "export type {",
    ...renderExportList(types),
    `} from "${FACADE_IMPORT}";`,
    ""
  ];
  return lines.join("\n");
}

/** 校验独立包清单字段（name / version / exports / types / files / sideEffects） */
export function validateManifest(packageJsonPath = PACKAGE_JSON_PATH) {
  const manifest = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
  const problems = [];
  if (manifest.name !== EXPECTED_MANIFEST.name) {
    problems.push(`name 应为 ${EXPECTED_MANIFEST.name}，当前 ${manifest.name}`);
  }
  if (
    typeof manifest.version !== "string" ||
    !SEMVER_PATTERN.test(manifest.version)
  ) {
    problems.push(
      `version 必须为合法 semver（如 1.0.1），当前 ${manifest.version}`
    );
  }
  if (manifest.type !== EXPECTED_MANIFEST.type) {
    problems.push(`type 应为 ${EXPECTED_MANIFEST.type}，当前 ${manifest.type}`);
  }
  if (manifest.sideEffects !== false) {
    problems.push("sideEffects 必须为 false（纯再导出，无副作用）");
  }
  if (manifest.main !== EXPECTED_MANIFEST.main) {
    problems.push(`main 应为 ${EXPECTED_MANIFEST.main}`);
  }
  if (manifest.module !== EXPECTED_MANIFEST.module) {
    problems.push(`module 应为 ${EXPECTED_MANIFEST.module}`);
  }
  if (manifest.types !== EXPECTED_MANIFEST.types) {
    problems.push(`types 应为 ${EXPECTED_MANIFEST.types}`);
  }
  const expectedRoot = {
    types: EXPECTED_MANIFEST.types,
    import: EXPECTED_MANIFEST.import
  };
  for (const key of [".", "./bundle"]) {
    const conditionExport = manifest.exports?.[key];
    if (!conditionExport || typeof conditionExport !== "object") {
      problems.push(`exports["${key}"] 缺失或不是条件导出对象`);
    } else if (
      conditionExport.types !== expectedRoot.types ||
      conditionExport.import !== expectedRoot.import
    ) {
      problems.push(
        `exports["${key}"] 应为 {types: "${expectedRoot.types}", import: "${expectedRoot.import}"}`
      );
    }
  }
  const files = manifest.files ?? [];
  if (!files.includes("dist")) {
    problems.push('files 必须包含 "dist"（宿主内旧产物）');
  }
  if (!files.includes("dist-bundle")) {
    problems.push('files 必须包含 "dist-bundle"（默认入口自包含产物）');
  }
  if (!manifest.peerDependencies?.vue) {
    problems.push("peerDependencies 必须声明共享运行时 vue（可选 peer）");
  }
  return problems;
}

/** 宿主耦合 / 裸模块说明符统一外置；仅包内 SDK 实现参与打包 */
function externalizeHostModules() {
  return {
    name: "xadmin-sdk-externalize-host",
    enforce: "pre",
    resolveId(source) {
      if (HOST_EXTERNAL_PREFIXES.some(prefix => source.startsWith(prefix))) {
        return { id: source, external: true };
      }
      if (
        source.startsWith(".") ||
        source.startsWith("/") ||
        source.startsWith("\0")
      ) {
        return null;
      }
      return { id: source, external: true };
    }
  };
}

function isExternalId(id) {
  if (HOST_EXTERNAL_PREFIXES.some(prefix => id.startsWith(prefix))) return true;
  if (id.startsWith(".") || id.startsWith("/") || id.startsWith("\0")) {
    return false;
  }
  return true;
}

/** 按宿主门面同步生成入口源码；返回是否发生写入 */
function syncEntrySource({ check }) {
  const facadeExports = collectFacadeExports();
  const expected = renderEntrySource(facadeExports);
  const current = existsSync(SOURCE_ENTRY_PATH)
    ? readFileSync(SOURCE_ENTRY_PATH, "utf-8")
    : "";
  if (current === expected) return { written: false, facadeExports };
  if (check) {
    throw new Error(
      "packages/xadmin-sdk/src/index.ts 与宿主门面导出面不同步，请运行 pnpm build:sdk 重新生成"
    );
  }
  mkdirSync(path.dirname(SOURCE_ENTRY_PATH), { recursive: true });
  writeFileSync(SOURCE_ENTRY_PATH, expected, "utf-8");
  return { written: true, facadeExports };
}

/** 校验构建产物：只含外置依赖、无宿主业务打包、导出面与门面一致 */
function validateArtifact(outputDir, facadeExports) {
  const jsPath = path.join(outputDir, "index.js");
  const dtsPath = path.join(outputDir, "index.d.ts");
  const code = readFileSync(jsPath, "utf-8");
  const problems = [];
  const MAX_BYTES = 200 * 1024;
  if (Buffer.byteLength(code, "utf-8") > MAX_BYTES) {
    problems.push(
      `dist/index.js 超过 ${MAX_BYTES} 字节（疑似把宿主业务 / Vue / Element 打入包体）`
    );
  }
  const sourceFile = ts.createSourceFile(
    jsPath,
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS
  );
  if (sourceFile.parseDiagnostics.length > 0) {
    problems.push("dist/index.js 不是合法 ESM 语法");
  }
  const imported = [];
  const exportedNames = new Set();
  for (const statement of sourceFile.statements) {
    if (ts.isImportDeclaration(statement)) {
      imported.push(statement.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier) {
        imported.push(statement.moduleSpecifier.text);
      }
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          exportedNames.add(element.name.text);
        }
      }
    }
  }
  for (const specifier of imported) {
    if (specifier.startsWith(".")) {
      problems.push(
        `dist/index.js 残留相对导入 ${specifier}（应外置或打包为单文件）`
      );
    }
  }
  if (code.includes("node_modules/")) {
    problems.push("dist/index.js 出现 node_modules 路径（疑似误打包外部依赖）");
  }
  const missing = facadeExports.runtime.filter(
    name => !exportedNames.has(name)
  );
  if (missing.length > 0) {
    problems.push(`dist/index.js 缺少门面运行时导出：${missing.join(", ")}`);
  }
  const dts = readFileSync(dtsPath, "utf-8");
  for (const key of [
    "reloadRuntimeExtension",
    "defineExtension",
    "invokeExtensionPoint"
  ]) {
    if (!dts.includes(key)) {
      problems.push(`dist/index.d.ts 缺少关键符号 ${key}`);
    }
  }
  return problems;
}

function parseArgs(argv) {
  const check = argv.includes("--check");
  const outIndex = argv.indexOf("--out-dir");
  const outDir = outIndex >= 0 ? argv[outIndex + 1] : DEFAULT_OUT_DIR;
  if (!outDir) throw new Error("--out-dir 缺少目录参数");
  return { check, outDir: path.resolve(outDir) };
}

async function main(argv) {
  const { check, outDir } = parseArgs(argv);
  const manifestProblems = validateManifest();
  if (manifestProblems.length > 0) {
    throw new Error(`包清单校验失败：\n  - ${manifestProblems.join("\n  - ")}`);
  }
  const { written, facadeExports } = syncEntrySource({ check });
  if (check) {
    console.log(
      `[ok] @xadmin-io/sdk 包清单与入口同步（运行时导出 ${facadeExports.runtime.length} 个 / 类型导出 ${facadeExports.types.length} 个）`
    );
    return;
  }
  if (written) {
    console.log("[sdk] 已按宿主门面重新生成 packages/xadmin-sdk/src/index.ts");
  }
  await build({
    configFile: false,
    root: CLIENT_ROOT,
    publicDir: false,
    logLevel: "warn",
    resolve: {
      alias: {
        "@": path.join(CLIENT_ROOT, "src"),
        "@build": path.join(CLIENT_ROOT, "build")
      }
    },
    plugins: [externalizeHostModules()],
    build: {
      outDir,
      emptyOutDir: true,
      target: "es2022",
      sourcemap: false,
      lib: {
        entry: SOURCE_ENTRY_PATH,
        formats: ["es"],
        fileName: () => "index.js"
      },
      rolldownOptions: { external: isExternalId }
    }
  });
  const dtsPath = path.join(outDir, "index.d.ts");
  writeFileSync(dtsPath, renderDeclaration(facadeExports), "utf-8");
  const problems = validateArtifact(outDir, facadeExports);
  if (problems.length > 0) {
    throw new Error(`SDK 产物校验失败：\n  - ${problems.join("\n  - ")}`);
  }
  const size = Buffer.byteLength(
    readFileSync(path.join(outDir, "index.js"), "utf-8"),
    "utf-8"
  );
  console.log(
    `[sdk] 构建完成：${path.relative(CLIENT_ROOT, outDir)}/index.js（${size} 字节）+ index.d.ts`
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
