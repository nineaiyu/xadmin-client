#!/usr/bin/env node
// runtime 扩展构建脚本：把扩展源码目录打包成宿主可加载的版本化产物。
//
// 输入布局（<source-dir>）：
//   xadmin.extension.json（清单）+ 清单声明的 entry / styles / locales 源文件。
// 输出布局（与宿主 extensions_store 规范布局一致）：
//   <out-dir>/<id>/<version>/xadmin.extension.json
//   <out-dir>/<id>/<version>/entry.js
//   <out-dir>/<id>/<version>/<styles 与 locales 相对路径>
//
// 构建约定：
// - 入口以 Vite ESM 库模式构建为单文件 `entry.js`（支持 .ts/.tsx/.js/.jsx/.vue，
//   .vue 依赖已安装的 @vitejs/plugin-vue；扩展自身相对导入参与打包）；
// - 共享运行时（见 runtime-shared.json 的唯一清单，宿主 import map 同源）外置，
//   由宿主 import map 提供；其余裸说明符分两类：宿主内部路径（`@/`、`@build/`、
//   `@xadmin-io/sdk/*` 子路径）在构建期直接报错——扩展运行在宿主之外，不能依赖宿主
//   内部实现；普通 npm 依赖只要能从扩展目录（或其上层）解析，就交给 Vite 打进
//   `entry.js`，解析不到才报错。构建后再断言产物只残留共享清单内的裸说明符；
// - 同版本覆盖已有输出目录且产物内容已变化时给出告警（stderr 与摘要 `warnings`）：
//   宿主按版本目录缓存资产，发布新内容应升版本；
// - 清单重写 `entry` 为 `entry.js`，剔除旧 `files` / `signature` 后按输出目录实际文件
//   重算 SHA-256；可选 `--sign-key` 用 Ed25519 私钥签名（输入与宿主
//   `extensions_trust.canonical_signature_payload` 一致）。
//
// 用法：
//   xadmin-ext <source-dir> --out <out-dir>
//     [--version <x.y.z>] [--minify] [--sign-key <pem>] [--key-id <id>] [--json]
import crypto from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import runtimeSharedManifest from "./runtime-shared.json" with { type: "json" };
import {
  MANIFEST_FILENAME,
  VERSION_PATTERN,
  canonicalJson,
  createSignaturePayload,
  errorMessage,
  loadSigningKey,
  normalizeSourceManifest,
  readJsonFile,
  signManifest
} from "./lib/runtime-extension-manifest.mjs";

export { canonicalJson, createSignaturePayload };

const OUTPUT_ENTRY_NAME = "entry.js";
const OUTPUT_ENTRY_CSS_NAME = "entry.css";

/**
 * 宿主经 import map 提供的共享运行时（外置，不打包进扩展产物）。
 * 与宿主 `src/sdk/plugin/runtimeShared.ts`、`build-sdk-bundle.mjs` 共用
 * `runtime-shared.json` 这份唯一清单（顺序即 import map 顺序）。
 */
export const SHARED_RUNTIME_EXTERNALS = Object.freeze(
  runtimeSharedManifest.modules.map(item => item.specifier)
);

const USAGE = `用法：xadmin-ext <source-dir> --out <out-dir> [选项]

选项：
  --out <out-dir>       输出根目录（产物写入 <out-dir>/<id>/<version>/）
  --version <x.y.z>     覆盖扩展清单 version
  --minify              压缩入口 bundle
  --sign-key <pem>      Ed25519 PKCS8 私钥 PEM 路径（签名写入清单 signature）
  --key-id <id>         keyId（缺省取私钥文件名去扩展名）
  --json                仅向 stdout 输出 JSON 摘要
  -h, --help            显示帮助`;

function requireSourceFile(sourceDir, relPath, label) {
  const fullPath = path.join(sourceDir, relPath);
  if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
    throw new Error(`${label}文件不存在：${fullPath}`);
  }
  return fullPath;
}

/** 复制清单声明的 styles / locales 到产物目录；locales 额外校验 JSON 合法性 */
function copyDeclaredAssets(sourceDir, versionDir, manifest) {
  for (const relPath of manifest.styles ?? []) {
    const sourcePath = requireSourceFile(sourceDir, relPath, "样式");
    const targetPath = path.join(versionDir, relPath);
    mkdirSync(path.dirname(targetPath), { recursive: true });
    cpSync(sourcePath, targetPath);
  }
  for (const [locale, relPath] of Object.entries(manifest.locales ?? {})) {
    const sourcePath = requireSourceFile(sourceDir, relPath, `词条 ${locale} `);
    let raw;
    try {
      raw = readFileSync(sourcePath, "utf8");
      JSON.parse(raw);
    } catch (error) {
      throw new Error(
        `词条 ${locale} 不是合法 JSON（${relPath}）：${errorMessage(error)}`
      );
    }
    const targetPath = path.join(versionDir, relPath);
    mkdirSync(path.dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, raw, "utf8");
  }
}

async function loadVuePlugin() {
  try {
    const module = await import("@vitejs/plugin-vue");
    return module.default ?? module;
  } catch {
    return null;
  }
}

/** 仅共享清单内的裸说明符外置；相对 / 绝对路径与可解析的普通 npm 依赖参与打包 */
function isExternalId(id) {
  if (SHARED_RUNTIME_EXTERNALS.includes(id)) return true;
  return false;
}

/** 宿主内部别名前缀：扩展运行在宿主之外，这些路径无法解析，也不允许依赖宿主内部实现 */
const HOST_INTERNAL_PREFIXES = Object.freeze(["@/", "@build/"]);
/** SDK 只能从根入口导入：`./bundle` 自带一份宿主实现，其注册表与宿主不互通 */
const SDK_ROOT_SPECIFIER = "@xadmin-io/sdk";

function isHostInternalSpecifier(source) {
  return (
    HOST_INTERNAL_PREFIXES.some(prefix => source.startsWith(prefix)) ||
    source.startsWith(`${SDK_ROOT_SPECIFIER}/`)
  );
}

/** 裸说明符对应的包名（去掉子路径）：`@scope/pkg/sub` → `@scope/pkg`，`pkg/sub` → `pkg` */
function packageNameOf(source) {
  const segments = source.split("/");
  return source.startsWith("@") ? segments.slice(0, 2).join("/") : segments[0];
}

/**
 * 构建期守卫（enforce: pre）：
 * - 共享运行时清单内的说明符外置，交给宿主 import map；
 * - 宿主内部路径（`@/`、`@build/`、`@xadmin-io/sdk/*`）与 Node 内置模块直接报错；
 * - 其它裸说明符交给 Vite 解析：能从扩展目录（或其上层 `node_modules`）解析的
 *   普通 npm 依赖随构建打进单文件 `entry.js`；解析不到的在此报错，而不是外置后
 *   在宿主运行时 404。相对 / 绝对路径与 Vite / 插件的虚拟模块交给默认解析。
 */
function sharedRuntimeGuardPlugin() {
  const shared = new Set(SHARED_RUNTIME_EXTERNALS);
  return {
    name: "xadmin-runtime-extension-shared-guard",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!importer || importer.includes("\0") || source.startsWith("\0")) {
        return null;
      }
      if (
        source.startsWith(".") ||
        source.startsWith("/") ||
        source.startsWith("file:")
      ) {
        return null;
      }
      // Vite / 插件的虚拟模块（如 vite/preload-helper）由内部解析
      if (source.startsWith("vite/") || source.startsWith("virtual:")) {
        return null;
      }
      if (shared.has(source)) return null;
      if (isHostInternalSpecifier(source)) {
        this.error(
          `不支持的宿主内部导入 "${source}"（来自 ${importer}）：runtime 扩展运行在宿主之外，` +
            "不能依赖宿主内部路径（@/、@build/）或 @xadmin-io/sdk 的子路径；" +
            "请从 @xadmin-io/sdk 根入口导入公开能力，或使用相对路径"
        );
      }
      if (source.startsWith("node:")) {
        this.error(
          `不支持的 Node 内置模块导入 "${source}"（来自 ${importer}）：扩展入口在浏览器中执行，不能依赖 Node 内置模块`
        );
      }
      const resolved = await this.resolve(source, importer, {
        skipSelf: true
      });
      if (!resolved) {
        this.error(
          `无法解析的裸模块导入 "${source}"（来自 ${importer}）：请先在扩展目录安装该依赖` +
            `（如 npm i ${packageNameOf(source)}）——可解析的 npm 依赖会被打包进 entry.js；` +
            "宿主内部路径（@/、@build/）不可用"
        );
      }
      return null;
    }
  };
}

const IMPORT_SPECIFIER_PATTERN =
  /(?:\bfrom\s*|\bimport\s*\(\s*)["']([^"']+)["']/g;

/** 构建后再次核对产物：普通 npm 依赖必须已打包，只允许相对导入与共享清单内裸说明符 */
function assertOnlySharedRuntimeImports(outDir) {
  const code = readFileSync(path.join(outDir, OUTPUT_ENTRY_NAME), "utf8");
  const shared = new Set(SHARED_RUNTIME_EXTERNALS);
  for (const match of code.matchAll(IMPORT_SPECIFIER_PATTERN)) {
    const specifier = match[1];
    if (specifier.startsWith("./") || specifier.startsWith("../")) continue;
    if (specifier.startsWith("data:") || specifier.startsWith("blob:"))
      continue;
    if (shared.has(specifier)) continue;
    throw new Error(`入口产物包含未在宿主共享运行时清单中的导入：${specifier}`);
  }
}

async function buildEntryBundle({
  sourceDir,
  entryPath,
  outDir,
  minify,
  vuePlugin
}) {
  try {
    await build({
      configFile: false,
      root: sourceDir,
      publicDir: false,
      logLevel: "warn",
      plugins: [
        sharedRuntimeGuardPlugin(),
        ...(vuePlugin ? [vuePlugin()] : [])
      ],
      build: {
        outDir,
        emptyOutDir: true,
        target: "es2022",
        sourcemap: false,
        minify: Boolean(minify),
        cssCodeSplit: false,
        lib: {
          entry: entryPath,
          formats: ["es"],
          fileName: () => OUTPUT_ENTRY_NAME,
          cssFileName: () => OUTPUT_ENTRY_CSS_NAME
        },
        rolldownOptions: { external: isExternalId }
      }
    });
  } catch (error) {
    const hint =
      !vuePlugin && /\.vue/i.test(errorMessage(error))
        ? "（未检测到 @vitejs/plugin-vue，当前仅支持 JS/TS/JSX/TSX 入口）"
        : "";
    throw new Error(`入口构建失败：${errorMessage(error)}${hint}`);
  }
  if (!existsSync(path.join(outDir, OUTPUT_ENTRY_NAME))) {
    throw new Error(`入口构建未产出 ${OUTPUT_ENTRY_NAME}`);
  }
  assertOnlySharedRuntimeImports(outDir);
}

function collectOutputFiles(dir, prefix = "") {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...collectOutputFiles(path.join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      files.push(rel);
    }
  }
  return files;
}

/** 输出目录内除清单自身外的全部文件相对路径 -> SHA-256 十六进制 */
function buildFilesMap(versionDir) {
  const files = {};
  for (const rel of collectOutputFiles(versionDir).sort()) {
    if (rel === MANIFEST_FILENAME) continue;
    const digest = crypto
      .createHash("sha256")
      .update(readFileSync(path.join(versionDir, rel)))
      .digest("hex");
    files[rel] = digest;
  }
  return files;
}

function buildOutputManifest(sourceManifest, styles, files) {
  const manifest = {
    schemaVersion: 1,
    id: sourceManifest.id,
    name: sourceManifest.name,
    version: sourceManifest.version
  };
  if (sourceManifest.host !== undefined) manifest.host = sourceManifest.host;
  if (sourceManifest.sdk !== undefined) manifest.sdk = sourceManifest.sdk;
  manifest.entry = OUTPUT_ENTRY_NAME;
  if (sourceManifest.styles !== undefined || styles.length > 0) {
    manifest.styles = styles;
  }
  if (sourceManifest.locales !== undefined) {
    manifest.locales = sourceManifest.locales;
  }
  manifest.files = files;
  return manifest;
}

/** 覆盖前读取既有产物清单的 `files`（不存在 / 损坏时返回 null），用于识别「同版本内容已变」 */
function readPreviousFiles(versionDir) {
  const manifestPath = path.join(versionDir, MANIFEST_FILENAME);
  if (!existsSync(manifestPath)) return null;
  try {
    const previous = readJsonFile(manifestPath, "既有产物清单");
    return previous &&
      typeof previous === "object" &&
      previous.files &&
      typeof previous.files === "object"
      ? previous.files
      : null;
  } catch {
    return null;
  }
}

/** 按路径排序后的 files 映射序列化，用于比较两次构建的产物内容是否一致 */
function filesFingerprint(files) {
  return JSON.stringify(
    Object.keys(files)
      .sort()
      .map(relPath => [relPath, String(files[relPath]).toLowerCase()])
  );
}

/**
 * 同版本覆盖告警：宿主以 `<id>/<version>` 为地址缓存扩展资产（一年 immutable），
 * 同版本重发后已打开的页面可能继续使用旧文件；已签名的清单也必须重新签并在服务端
 * 覆盖安装。发布新内容应升版本。
 */
function sameVersionOverwriteWarning(id, version) {
  return (
    `同版本 ${id}@${version} 的输出目录已存在且产物内容已变化，已覆盖：` +
    "宿主按 <id>/<version> 地址缓存扩展资产（一年 immutable），已打开的页面可能继续使用旧文件；" +
    "同版本重发必须重新签名并在服务端覆盖安装，发布新内容请升版本。"
  );
}

/** 构建入口到临时目录，再整体落到版本化产物目录；返回被覆盖的旧产物 `files`（无则 null） */
async function prepareOutput({
  sourceDir,
  sourceManifest,
  entryPath,
  outBase,
  minify
}) {
  const versionDir = path.join(
    outBase,
    sourceManifest.id,
    sourceManifest.version
  );
  const previousFiles = readPreviousFiles(versionDir);
  const stagingDir = mkdtempSync(path.join(tmpdir(), "xadmin-runtime-ext-"));
  try {
    const vuePlugin = await loadVuePlugin();
    const buildDir = path.join(stagingDir, "build");
    await buildEntryBundle({
      sourceDir,
      entryPath,
      outDir: buildDir,
      minify,
      vuePlugin
    });
    rmSync(versionDir, { recursive: true, force: true });
    mkdirSync(versionDir, { recursive: true });
    cpSync(buildDir, versionDir, { recursive: true });
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }
  return { versionDir, previousFiles };
}

/**
 * 构建 runtime 扩展并返回摘要；任何校验 / 构建失败均抛错（由 CLI 转成非 0 退出码）。
 * `warnings` 为不阻断构建的提醒（如「同版本覆盖且内容已变」），始终是数组。
 */
export async function buildRuntimeExtension(options) {
  const sourceDir = path.resolve(options.sourceDir ?? "");
  if (
    !options.sourceDir ||
    !existsSync(sourceDir) ||
    !statSync(sourceDir).isDirectory()
  ) {
    throw new Error(`扩展源码目录不存在：${sourceDir}`);
  }
  if (!options.outDir) throw new Error("缺少 --out <out-dir> 参数");
  const outBase = path.resolve(options.outDir);
  const manifestPath = path.join(sourceDir, MANIFEST_FILENAME);
  const sourceManifest = normalizeSourceManifest(
    readJsonFile(manifestPath, "扩展清单"),
    manifestPath
  );
  if (options.version !== undefined) {
    if (!VERSION_PATTERN.test(String(options.version))) {
      throw new Error(
        `--version 不合法（需为 x.y.z）：${String(options.version)}`
      );
    }
    sourceManifest.version = options.version;
  }
  const entryPath = requireSourceFile(sourceDir, sourceManifest.entry, "入口");
  const signingKey = loadSigningKey(options);
  const { versionDir, previousFiles } = await prepareOutput({
    sourceDir,
    sourceManifest,
    entryPath,
    outBase,
    minify: Boolean(options.minify)
  });
  const styles = [...(sourceManifest.styles ?? [])];
  copyDeclaredAssets(sourceDir, versionDir, sourceManifest);
  if (
    existsSync(path.join(versionDir, OUTPUT_ENTRY_CSS_NAME)) &&
    !styles.includes(OUTPUT_ENTRY_CSS_NAME)
  ) {
    styles.push(OUTPUT_ENTRY_CSS_NAME);
  }
  const files = buildFilesMap(versionDir);
  const warnings =
    previousFiles &&
    filesFingerprint(previousFiles) !== filesFingerprint(files)
      ? [
          sameVersionOverwriteWarning(
            sourceManifest.id,
            sourceManifest.version
          )
        ]
      : [];
  const manifest = buildOutputManifest(sourceManifest, styles, files);
  const finalManifest = signingKey
    ? signManifest(manifest, signingKey)
    : manifest;
  const finalManifestPath = path.join(versionDir, MANIFEST_FILENAME);
  writeFileSync(
    finalManifestPath,
    `${JSON.stringify(finalManifest, null, 2)}\n`,
    "utf8"
  );
  return {
    ok: true,
    id: finalManifest.id,
    version: finalManifest.version,
    outDir: versionDir,
    manifestPath: finalManifestPath,
    files: finalManifest.files,
    entry: finalManifest.entry,
    styles: finalManifest.styles ?? [],
    locales: finalManifest.locales ?? {},
    signed: Boolean(finalManifest.signature),
    problems: [],
    warnings
  };
}

export function parseCliArgs(argv) {
  const options = {
    sourceDir: "",
    outDir: "",
    version: undefined,
    minify: false,
    signKeyPath: undefined,
    keyId: undefined,
    json: false,
    help: false
  };
  const valueFlags = new Map([
    ["--out", "outDir"],
    ["--version", "version"],
    ["--sign-key", "signKeyPath"],
    ["--key-id", "keyId"]
  ]);
  const positional = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--minify") {
      options.minify = true;
      continue;
    }
    if (arg === "--json") {
      options.json = true;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (valueFlags.has(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new Error(`${arg} 缺少参数值`);
      }
      options[valueFlags.get(arg)] = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("-")) throw new Error(`未知选项：${arg}`);
    positional.push(arg);
  }
  if (options.help) return options;
  if (positional.length === 0) {
    throw new Error(
      "缺少扩展源码目录参数（用法：xadmin-ext <source-dir> --out <out-dir>）"
    );
  }
  if (positional.length > 1) {
    throw new Error(`多余的参数：${positional.slice(1).join(" ")}`);
  }
  options.sourceDir = positional[0];
  if (!options.outDir) throw new Error("缺少 --out <out-dir> 参数");
  return options;
}

function failureSummary(options, error) {
  return {
    ok: false,
    id: null,
    version: null,
    outDir: options?.outDir ? path.resolve(options.outDir) : null,
    manifestPath: null,
    files: {},
    entry: null,
    styles: [],
    locales: {},
    signed: false,
    problems: [errorMessage(error)],
    warnings: []
  };
}

function formatSummary(summary) {
  const locales = Object.entries(summary.locales)
    .map(([locale, relPath]) => `${locale}=${relPath}`)
    .join(", ");
  const fileKeys = Object.keys(summary.files);
  return [
    `[runtime-extension] 构建完成：${summary.id}@${summary.version}`,
    `  输出目录：${summary.outDir}`,
    `  清单：${summary.manifestPath}`,
    `  入口：${summary.entry}`,
    `  样式：${summary.styles.length > 0 ? summary.styles.join(", ") : "无"}`,
    `  词条：${locales || "无"}`,
    `  文件（${fileKeys.length}）：${fileKeys.join(", ")}`,
    `  签名：${summary.signed ? "已签名" : "未签名"}`
  ].join("\n");
}

export async function runCli(argv) {
  let options = { json: argv.includes("--json") };
  try {
    options = parseCliArgs(argv);
    if (options.help) {
      console.log(USAGE);
      return 0;
    }
    const summary = await buildRuntimeExtension(options);
    // 告警不阻断构建：--json 模式下 stdout 只能是摘要，告警一律写 stderr
    for (const warning of summary.warnings) {
      console.error(`[runtime-extension] 告警：${warning}`);
    }
    if (options.json) console.log(JSON.stringify(summary, null, 2));
    else console.log(formatSummary(summary));
    return 0;
  } catch (error) {
    const summary = failureSummary(options, error);
    if (options.json) console.log(JSON.stringify(summary, null, 2));
    console.error(`[runtime-extension] 构建失败：${errorMessage(error)}`);
    return 1;
  }
}

/** CLI 入口别名（供 bin 与宿主兼容脚本调用） */
export { runCli as main };

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCli(process.argv.slice(2)).then(code => {
    process.exitCode = code;
  });
}
