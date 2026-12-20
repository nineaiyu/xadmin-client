#!/usr/bin/env node
// `@xadmin-io/sdk` 自包含（bundle）构建脚本，产出发布包默认入口 `"."` 与兼容别名
// `"./bundle"` 共用的自包含产物 `dist-bundle/`。
//
// 与 `pnpm build:sdk`（`build-sdk-package.mjs`，宿主内旧产物）的差异：
// - `build:sdk` 把宿主耦合模块（`@/`、`@build/`）与裸模块一律外置，输出 `dist/`，
//   依赖宿主 import map，仅保留为宿主内构建 / 测试使用的旧产物（非发布包默认入口）；
// - 本脚本把宿主源码（`@/`、`@build/`、`@xadmin-io/sdk` 别名）与除共享运行时外的
//   第三方依赖一并打包进单文件 `index.js`；外置清单与宿主 import map / CLI 白名单同源
//   （`packages/xadmin-cli/src/runtime-shared.json`，SDK 自身不在外置清单内），产物不再
//   残留 `@/` / `@build/` / 相对导入或未声明的裸说明符；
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
const RUNTIME_SHARED_MANIFEST_PATH = path.join(
  CLIENT_ROOT,
  "packages/xadmin-cli/src/runtime-shared.json"
);
const runtimeSharedManifest = JSON.parse(
  readFileSync(RUNTIME_SHARED_MANIFEST_PATH, "utf-8")
);

/** 宿主内部别名前缀：自包含模式下参与打包，不保留在产物中 */
const HOST_ALIAS_PREFIXES = ["@/", "@build/"];
const SDK_SELF_SPECIFIER = "@xadmin-io/sdk";
/**
 * 宿主经 import map / 宿主实例提供的共享运行时（外置）。
 * 与宿主 import map、CLI 白名单共用 `runtime-shared.json`；SDK 自身不在清单内。
 */
export const SHARED_RUNTIME_EXTERNALS = Object.freeze(
  runtimeSharedManifest.modules
    .map(item => item.specifier)
    .filter(specifier => specifier !== SDK_SELF_SPECIFIER)
);
/**
 * 自包含产物体积上限。全量内联第三方依赖（原先仅 5 个共享运行时外置、
 * 其余 36 个包根外置）后实测约 8.7 MB（gzip 约 2.5 MB）；旧 8 MB 上限已不适用，
 * 留余量到 12 MB，超过仍判失败。
 */
export const MAX_BUNDLE_BYTES = 12 * 1024 * 1024;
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

/** 从模块 id 解析所属 npm 包根目录（取最后一个 node_modules 段，适配 pnpm 嵌套路径） */
function packageDirFromModuleId(moduleId) {
  const normalized = moduleId.replace(/\\/g, "/").split("?")[0];
  const marker = "/node_modules/";
  const index = normalized.lastIndexOf(marker);
  if (index < 0) return null;
  const rest = normalized.slice(index + marker.length).split("/");
  if (!rest[0]) return null;
  const parts = rest[0].startsWith("@") ? rest.slice(0, 2) : rest.slice(0, 1);
  if (parts.length < (rest[0].startsWith("@") ? 2 : 1)) return null;
  return normalized.slice(0, index + marker.length) + parts.join("/");
}

function readLicenseText(dir) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return "";
  }
  for (const name of entries.sort()) {
    if (!/^(licen[cs]e|copying)([.-].*)?$/i.test(name)) continue;
    try {
      return readFileSync(path.join(dir, name), "utf-8").trim();
    } catch {
      // 目录等不可读项跳过
    }
  }
  return "";
}

/** 读取被内联第三方包的包名 / 版本 / 许可 / 许可全文 */
function readBundledPackageMeta(moduleId) {
  const dir = packageDirFromModuleId(moduleId);
  if (!dir) return null;
  const manifestPath = path.join(dir, "package.json");
  if (!existsSync(manifestPath)) return null;
  try {
    const pkg = JSON.parse(readFileSync(manifestPath, "utf-8"));
    const license =
      typeof pkg.license === "string"
        ? pkg.license
        : typeof pkg.license?.type === "string"
          ? pkg.license.type
          : Array.isArray(pkg.licenses)
            ? pkg.licenses
                .map(item => item?.type)
                .filter(Boolean)
                .join(" OR ")
            : "UNKNOWN";
    return {
      name: pkg.name ?? path.basename(dir),
      version: pkg.version ?? "0.0.0",
      license: license || "UNKNOWN",
      licenseText: readLicenseText(dir)
    };
  } catch {
    return null;
  }
}

function renderThirdPartyNotices(packages) {
  const lines = [
    "# 第三方许可声明（@xadmin-io/sdk bundle）",
    "",
    "`dist-bundle/index.js` 内联了以下第三方包（按包名排序）；随包发布其许可证文本。",
    "共享运行时（`vue` / `vue-router` / `pinia` / `element-plus` / `@element-plus/icons-vue` / `echarts`）",
    "仍由消费者提供、不在本清单内。",
    "",
    "| 包 | 版本 | 许可 |",
    "| --- | --- | --- |",
    ...packages.map(
      item => `| ${item.name} | ${item.version} | ${item.license} |`
    ),
    ""
  ];
  for (const item of packages) {
    lines.push(
      `## ${item.name}@${item.version}`,
      "",
      `许可：${item.license}`,
      ""
    );
    if (item.licenseText) {
      lines.push("```text", item.licenseText, "```", "");
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** 在 generateBundle 阶段收集被内联的 node_modules 包（用于生成许可声明） */
function bundledPackagesPlugin(bundledPackages) {
  return {
    name: "xadmin-sdk-bundled-packages",
    generateBundle(_options, bundle) {
      const moduleIds = new Set();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") continue;
        for (const id of output.moduleIds ?? []) moduleIds.add(id);
      }
      if (moduleIds.size === 0 && typeof this.getModuleIds === "function") {
        for (const id of this.getModuleIds()) moduleIds.add(id);
      }
      for (const id of moduleIds) {
        if (!id.includes("node_modules")) continue;
        const meta = readBundledPackageMeta(id);
        if (!meta) continue;
        const key = `${meta.name}@${meta.version}`;
        if (!bundledPackages.has(key)) bundledPackages.set(key, meta);
      }
    }
  };
}

/** 返回说明符所属的共享运行时包（含其子路径导入，如 element-plus/es/...），否则 null */
function sharedRuntimePackageOf(specifier) {
  return (
    SHARED_RUNTIME_EXTERNALS.find(
      shared => specifier === shared || specifier.startsWith(`${shared}/`)
    ) ?? null
  );
}

/** 仅外置声明的共享运行时（含其子路径）；其余第三方依赖、宿主别名、虚拟模块、样式与相对路径均打包 */
export function isBundleExternalId(id) {
  if (isVirtualSpecifier(id)) return false;
  if (isStyleSpecifier(id)) return false;
  if (id === SDK_SELF_SPECIFIER) return false;
  if (HOST_ALIAS_PREFIXES.some(prefix => id.startsWith(prefix))) return false;
  if (id.startsWith("\0")) return false;
  if (id.startsWith(".") || id.startsWith("/")) return false;
  return sharedRuntimePackageOf(id) !== null;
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
    if (
      !specifier.startsWith(".") &&
      !specifier.startsWith("/") &&
      !HOST_ALIAS_PREFIXES.some(prefix => specifier.startsWith(prefix)) &&
      specifier !== SDK_SELF_SPECIFIER &&
      sharedRuntimePackageOf(specifier) === null
    ) {
      problems.push(
        `index.js 残留未声明共享清单的导入：${specifier}（应打包进 bundle 或加入 runtime-shared.json）`
      );
    }
  }
  // 打包器会在模块边界写 `// node_modules/...` 注释；只看非注释代码是否泄漏该路径
  const codeWithoutLineComments = code
    .split("\n")
    .filter(line => !line.trimStart().startsWith("//"))
    .join("\n");
  if (codeWithoutLineComments.includes("node_modules/")) {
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
  const noticesPath = path.join(outDir, "THIRD_PARTY_NOTICES.md");
  if (!existsSync(noticesPath)) {
    problems.push("缺少第三方许可声明 THIRD_PARTY_NOTICES.md");
  } else if (readFileSync(noticesPath, "utf-8").trim().length < 100) {
    problems.push("THIRD_PARTY_NOTICES.md 内容为空（应列出被内联的第三方包）");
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
  const bundledPackages = new Map();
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
      Icons({ compiler: "vue3", scale: 1 }),
      bundledPackagesPlugin(bundledPackages)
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
  writeFileSync(
    path.join(outDir, "THIRD_PARTY_NOTICES.md"),
    renderThirdPartyNotices(
      [...bundledPackages.values()].sort((a, b) => a.name.localeCompare(b.name))
    ),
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
    size,
    bundledPackages: [...bundledPackages.keys()].sort()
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
    `[sdk-bundle] 说明：仅外置声明的共享运行时（${SHARED_RUNTIME_EXTERNALS.join(" / ")}）；其余 ${summary.bundledPackages.length} 个第三方包已内联，许可见 THIRD_PARTY_NOTICES.md；index.d.ts 为自包含声明（插件 API 精确、宿主组件简化，仅依赖 vue 类型）。`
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
