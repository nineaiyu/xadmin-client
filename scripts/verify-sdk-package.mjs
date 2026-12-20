#!/usr/bin/env node
// `@xadmin-io/sdk` 发布包内容校验（发布前门禁）。
//
// 通过 `npm pack --dry-run --json --ignore-scripts` 读取实际会进入 tarball 的文件清单
// （不落盘 tarball、不执行生命周期脚本），校验：
// - 必需产物齐全：默认入口自包含产物 dist-bundle/index.js + dist-bundle/index.d.ts +
//   dist-bundle/style.css + dist-bundle/THIRD_PARTY_NOTICES.md（`./bundle` 为同一产物的
//   兼容别名）、宿主内旧产物 dist/index.js + dist/index.d.ts、README.md；
// - package.json 声明的主入口 / 类型 / 导出目标都随发布包存在；
// - 不含源码 / 依赖目录 / 测试文件（src/、node_modules/、tests/、__tests__/、*.spec.*）。
//
// 输出 JSON 摘要：{ ok, files, size, problems }；失败退出码非 0。
//
// 用法：
//   node scripts/verify-sdk-package.mjs                     # 校验 packages/xadmin-sdk
//   node scripts/verify-sdk-package.mjs --package-dir <dir> # 校验指定包目录（测试用）
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
export const DEFAULT_PACKAGE_DIR = path.join(
  CLIENT_ROOT,
  "packages/xadmin-sdk"
);

/** 发布包必须包含的产物（自包含默认入口 + 宿主内旧产物 + 说明） */
export const REQUIRED_PACK_FILES = Object.freeze([
  "package.json",
  "README.md",
  "dist/index.js",
  "dist/index.d.ts",
  "dist-bundle/index.js",
  "dist-bundle/index.d.ts",
  "dist-bundle/style.css",
  "dist-bundle/THIRD_PARTY_NOTICES.md"
]);

/** 不允许进入发布包的路径前缀 */
const FORBIDDEN_PREFIXES = ["src/", "node_modules/", "tests/", "__tests__/"];
/** 测试文件命名特征 */
const TEST_FILE_PATTERN =
  /(?:^|\/)(?:__tests__|tests?)\/|\.(?:spec|test)\.[cm]?[jt]sx?$/;

/** 解析 npm pack --dry-run --json 输出（容忍前后非 JSON 噪声） */
export function parsePackJson(stdout) {
  const text = String(stdout ?? "").trim();
  if (!text) return null;
  const attempts = [text];
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start >= 0 && end > start) attempts.push(text.slice(start, end + 1));
  for (const candidate of attempts) {
    try {
      const parsed = JSON.parse(candidate);
      const entry = Array.isArray(parsed) ? parsed[0] : parsed;
      if (entry && typeof entry === "object") return entry;
    } catch {
      // 继续尝试下一种提取方式
    }
  }
  return null;
}

/** 校验打包文件清单：必需产物齐全且不含源码 / 依赖 / 测试文件 */
export function validatePackedFiles(filePaths) {
  const problems = [];
  const paths = Array.isArray(filePaths) ? filePaths : [];
  const present = new Set(paths);
  for (const required of REQUIRED_PACK_FILES) {
    if (!present.has(required)) {
      problems.push(`发布包缺少必需文件：${required}`);
    }
  }
  for (const filePath of paths) {
    if (FORBIDDEN_PREFIXES.some(prefix => filePath.startsWith(prefix))) {
      problems.push(`发布包不应包含路径：${filePath}`);
    } else if (TEST_FILE_PATTERN.test(filePath)) {
      problems.push(`发布包不应包含测试文件：${filePath}`);
    }
  }
  return problems;
}

/** 校验 package.json 声明的主入口 / 类型 / 导出目标都进入了发布包 */
export function validateManifestEntries(manifest, filePaths) {
  const problems = [];
  const present = new Set(Array.isArray(filePaths) ? filePaths : []);
  const normalize = target => String(target).replace(/^\.\//, "");
  const declared = [];
  for (const field of ["main", "module", "types"]) {
    if (typeof manifest?.[field] === "string") {
      declared.push({ label: field, target: manifest[field] });
    }
  }
  const exportsField = manifest?.exports;
  if (exportsField && typeof exportsField === "object") {
    for (const [key, value] of Object.entries(exportsField)) {
      const targets =
        typeof value === "string"
          ? [value]
          : value && typeof value === "object"
            ? Object.values(value)
            : [];
      for (const target of targets) {
        if (typeof target === "string") {
          declared.push({ label: `exports[${JSON.stringify(key)}]`, target });
        }
      }
    }
  }
  for (const { label, target } of declared) {
    const rel = normalize(target);
    if (!present.has(rel)) {
      problems.push(`包清单 ${label} 指向的文件不在发布包内：${rel}`);
    }
  }
  return problems;
}

/** 执行 npm pack --dry-run 并校验包内容，返回 JSON 摘要 */
export function verifySdkPackage(options = {}) {
  const packageDir = path.resolve(options.packageDir ?? DEFAULT_PACKAGE_DIR);
  let entry;
  try {
    const stdout = execFileSync(
      "npm",
      ["pack", "--dry-run", "--json", "--ignore-scripts"],
      {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"]
      }
    );
    entry = parsePackJson(stdout);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      files: [],
      size: 0,
      problems: [`npm pack --dry-run 执行失败：${message}`]
    };
  }
  if (!entry) {
    return {
      ok: false,
      files: [],
      size: 0,
      problems: ["无法解析 npm pack --dry-run --json 输出"]
    };
  }
  const files = (entry.files ?? [])
    .map(file => file.path)
    .filter(filePath => typeof filePath === "string")
    .sort();
  const problems = validatePackedFiles(files);
  try {
    const manifest = JSON.parse(
      readFileSync(path.join(packageDir, "package.json"), "utf-8")
    );
    problems.push(...validateManifestEntries(manifest, files));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    problems.push(`无法读取包清单 package.json：${message}`);
  }
  const size =
    typeof entry.size === "number"
      ? entry.size
      : (entry.files ?? []).reduce(
          (total, file) => total + (file.size ?? 0),
          0
        );
  return {
    ok: problems.length === 0,
    files,
    size,
    problems
  };
}

function parseArgs(argv) {
  const index = argv.indexOf("--package-dir");
  const packageDir = index >= 0 ? argv[index + 1] : DEFAULT_PACKAGE_DIR;
  if (!packageDir) throw new Error("--package-dir 缺少目录参数");
  return { packageDir: path.resolve(packageDir) };
}

function main(argv) {
  const { packageDir } = parseArgs(argv);
  const summary = verifySdkPackage({ packageDir });
  console.log(JSON.stringify(summary, null, 2));
  if (!summary.ok) process.exit(1);
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2));
}
