#!/usr/bin/env node
// `@xadmin-io/cli` 发布链路脚本（默认预演，显式 --publish 才真正执行 npm publish）。
//
// 流程：
// 1. 校验包目录 `packages/xadmin-cli` 与清单（name / version / access / bin / exports）；
// 2. 通过 `npm pack --dry-run --json --ignore-scripts` 校验发布包内容（必需文件齐全、
//    不含 node_modules / 测试文件），不落盘 tarball、不执行生命周期脚本；
// 3. `--dry-run`（默认）：输出将发布的文件清单 / 大小 / 版本 / 包名摘要并退出 0；
// 4. `--publish`：读取发布凭据（npmjs 用 `NPM_TOKEN` 或 `NODE_AUTH_TOKEN`；自建 registry
//    用 `XADMIN_NPM_PUBLISH_TOKEN`），缺失时输出指引并以非零退出（不联网）；凭据写入权限
//    0600 的临时 `.npmrc`（经 NPM_CONFIG_USERCONFIG 传入），执行 `npm publish --ignore-scripts`
//    后立即删除临时文件，日志 / JSON 均不输出 token。
// 5. 发布纪律：`--release-tag` 必须是本包专属 `<prefix><version>`（@xadmin-io/cli 只接受
//    npm-cli-vX.Y.Z，vX.Y.Z / X.Y.Z / 其他包前缀一律拒绝且不调用 npm）；dist-tag 只允许白名单；
//    npm 公共仓必须启用 `--provenance`（GitHub Actions OIDC，需 workflow `id-token: write`
//    与 package.json 的 repository 字段）；自建 registry 可用 `--no-provenance` 显式关闭
//    OIDC provenance 并在 JSON 摘要 / 发布记录中标注，鉴权由 token 完成；
// 6. registry 主机白名单：默认只允许 npm 公共仓（`https://registry.npmjs.org/`，仅 https）或
//    本机回环地址（仅供 dry-run / 本地桩 registry 测试）；自建 registry 需显式传
//    `--allow-private-registry` 且仅允许 https（workflow 仅在仓库 secret
//    `XADMIN_NPM_REGISTRY_URL` 非空时传入），未开启时任意外部主机在参数解析阶段即报错，
//    避免发布令牌被导向非预期主机。
//
// 用法：
//   node scripts/publish-cli.mjs --dry-run [--json]
//   node scripts/publish-cli.mjs --publish [--registry <url>] [--allow-private-registry]
//                                 [--tag <dist-tag>] [--access public|restricted]
//                                 [--json] [--provenance | --no-provenance]
//                                 --release-tag <npm-cli-vX.Y.Z>
//
// 输出结构化摘要：{ ok, action, package, version, files, totalSize, registry, tag, dryRun,
// provenance: { enabled, required, reason }, problems }；
// `--json` 时 stdout 仅输出单个合法 JSON；失败退出码非 0。
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveProvenancePolicy,
  resolveRegistryKind,
  resolveRegistryToken,
  validateDistTag,
  validateOtp,
  validateProvenanceEnv,
  validatePublishAuth,
  validateRegistryUrl,
  validateReleaseTag
} from "./lib/publish-policy.mjs";

const CLIENT_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
export const DEFAULT_PACKAGE_DIR = path.join(
  CLIENT_ROOT,
  "packages/xadmin-cli"
);
export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
export const DEFAULT_TAG = "latest";
export const DEFAULT_ACCESS = "public";
const ACCESS_VALUES = new Set(["public", "restricted"]);
/** 发布包必须包含的文件（包清单 + 说明 + 可执行入口 + 构建实现） */
export const REQUIRED_PACK_FILES = Object.freeze([
  "package.json",
  "README.md",
  "bin/xadmin-ext.mjs",
  "src/build-runtime-extension.mjs",
  "src/lib/runtime-extension-manifest.mjs"
]);
/** 不允许进入发布包的路径前缀 */
const FORBIDDEN_PREFIXES = ["node_modules/", "tests/", "__tests__/"];
/** 测试文件命名特征 */
const TEST_FILE_PATTERN =
  /(?:^|\/)(?:__tests__|tests?)\/|\.(?:spec|test)\.[cm]?[jt]sx?$/;

/** 解析命令行参数；未知参数 / 缺失参数值 / 冲突组合直接抛错 */
export function parsePublishArgs(argv = []) {
  const options = {
    dryRun: true,
    publish: false,
    registry: DEFAULT_REGISTRY,
    tag: DEFAULT_TAG,
    access: DEFAULT_ACCESS,
    json: false,
    packageDir: DEFAULT_PACKAGE_DIR,
    releaseTag: "",
    otp: "",
    provenance: false,
    noProvenance: false,
    allowPrivateRegistry: false
  };
  let explicitDryRun = false;
  for (let index = 0; index < argv.length; index += 1) {
    const raw = argv[index];
    const eqIndex = raw.indexOf("=");
    const flag = eqIndex >= 0 ? raw.slice(0, eqIndex) : raw;
    const inlineValue = eqIndex >= 0 ? raw.slice(eqIndex + 1) : undefined;
    const takeValue = () => {
      if (inlineValue !== undefined) return inlineValue;
      const next = argv[index + 1];
      if (next === undefined || next.startsWith("--")) {
        throw new Error(`${flag} 缺少参数值`);
      }
      index += 1;
      return next;
    };
    switch (flag) {
      case "--dry-run":
        explicitDryRun = true;
        options.dryRun = true;
        break;
      case "--publish":
        options.publish = true;
        break;
      case "--json":
        options.json = true;
        break;
      case "--registry":
        options.registry = takeValue().trim();
        break;
      case "--allow-private-registry":
        options.allowPrivateRegistry = true;
        break;
      case "--tag":
        options.tag = takeValue().trim();
        break;
      case "--access":
        options.access = takeValue().trim();
        break;
      case "--release-tag":
        options.releaseTag = takeValue().trim();
        break;
      case "--otp": {
        const otp = takeValue().trim();
        const problem = validateOtp(otp);
        if (problem) throw new Error(problem);
        options.otp = otp;
        break;
      }
      case "--provenance":
        options.provenance = true;
        break;
      case "--no-provenance":
        options.noProvenance = true;
        break;
      default:
        throw new Error(`未知参数：${raw}`);
    }
  }
  if (options.publish && explicitDryRun) {
    throw new Error("--dry-run 与 --publish 不能同时使用");
  }
  if (options.provenance && options.noProvenance) {
    throw new Error("--provenance 与 --no-provenance 不能同时使用");
  }
  if (options.publish) options.dryRun = false;
  if (!ACCESS_VALUES.has(options.access)) {
    throw new Error(
      `--access 只支持 public | restricted，当前值：${options.access}`
    );
  }
  if (!options.registry) throw new Error("--registry 不能为空");
  const registryCheck = validateRegistry(options.registry, {
    allowPrivateRegistry: options.allowPrivateRegistry
  });
  if (registryCheck.problem) throw new Error(registryCheck.problem);
  options.registry = registryCheck.registry;
  const tagProblem = validateDistTag(options.tag);
  if (tagProblem) throw new Error(tagProblem);
  options.packageDir = path.resolve(options.packageDir);
  return options;
}

/**
 * 读取发布凭据（不回显到日志）：
 * npmjs 默认 NPM_TOKEN 优先、其次 NODE_AUTH_TOKEN；自建 registry（registryKind=private）
 * 优先 XADMIN_NPM_PUBLISH_TOKEN，不回退 NPM_TOKEN 以免 npmjs 令牌被发往自建主机。
 */
export function resolvePublishToken(env = process.env, options = {}) {
  return resolveRegistryToken(env, options);
}

/**
 * 校验并规范化 registry 地址：必须为带 http/https 协议的完整 URL、不得内嵌凭据，且主机
 * 在白名单内（npm 公共仓 `registry.npmjs.org` 仅 https；本机回环仅供 dry-run / 本地桩测试；
 * 自建 registry 需显式 `allowPrivateRegistry` 且仅 https），路径统一补尾斜杠。
 * 返回 `{ registry, problem }`；合法时 problem 为 null，非法时 registry 保留去空白原值。
 */
export function validateRegistry(registry, options = {}) {
  return validateRegistryUrl(registry, options);
}

export function normalizeRegistry(registry, options = {}) {
  return validateRegistry(registry, options).registry;
}

/** 将已校验的 registry 字符串转成 URL 目标对象；非法返回 null（用于 kind / provenance 判定） */
function registryTargetOf(registry) {
  try {
    return new URL(registry);
  } catch {
    return null;
  }
}

/** 生成 `.npmrc` 的认证行：`//host/path/:_authToken=<token>` */
export function buildAuthLine(registry, token) {
  let url;
  try {
    url = new URL(registry);
  } catch {
    throw new Error(`无效的 registry 地址：${registry}`);
  }
  const pathname = url.pathname.endsWith("/")
    ? url.pathname
    : `${url.pathname}/`;
  return `//${url.host}${pathname}:_authToken=${token}`;
}

/** 生成临时 `.npmrc` 内容（仅 registry 与认证行） */
export function renderNpmrc({ registry, token }) {
  return [`registry=${registry}`, buildAuthLine(registry, token), ""].join(
    "\n"
  );
}

/** 创建权限 0600 的临时 npmrc（独立临时目录，便于整体清理） */
export function createTempNpmrc({ registry, token, tmpDir = tmpdir() }) {
  const dir = mkdtempSync(path.join(tmpDir, "xadmin-cli-publish-"));
  const file = path.join(dir, ".npmrc");
  writeFileSync(file, renderNpmrc({ registry, token }), {
    encoding: "utf-8",
    mode: 0o600
  });
  return { dir, file };
}

export function cleanupTempNpmrc(dir) {
  if (!dir) return;
  rmSync(dir, { recursive: true, force: true });
}

/** 将输出中的 token 替换为占位符，避免泄漏到日志 / JSON / 错误信息 */
export function redactSecret(text, secret) {
  let result = String(text ?? "");
  if (secret) result = result.split(secret).join("***");
  return result.replace(/(_authToken=)\S+/g, "$1***");
}

function truncateTail(text, maxLength = 800) {
  const value = String(text ?? "").trim();
  if (value.length <= maxLength) return value;
  return `…${value.slice(value.length - maxLength)}`;
}

function defaultRunCommand({ command, args, cwd, env }) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"]
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error ? result.error.message : ""
  };
}

function describeCommandFailure(result, token) {
  const detail = result.stderr || result.stdout || result.error || "";
  return truncateTail(redactSecret(detail, token));
}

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

/** 校验打包文件清单：必需文件齐全且不含依赖 / 测试文件 */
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

/** 校验包清单字段（name / version / access / bin / exports）与目标文件存在性 */
function validateManifest(packageDir, summary) {
  const manifestPath = path.join(packageDir, "package.json");
  if (!existsSync(manifestPath)) {
    summary.problems.push(`包目录无效：缺少 ${manifestPath}`);
    return null;
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    summary.problems.push(`无法解析包清单 ${manifestPath}：${message}`);
    return null;
  }
  summary.package = typeof manifest.name === "string" ? manifest.name : null;
  summary.version =
    typeof manifest.version === "string" ? manifest.version : null;
  if (!summary.package) summary.problems.push("包清单缺少 name");
  if (!summary.version) summary.problems.push("包清单缺少 version");
  const access =
    manifest.publishConfig && typeof manifest.publishConfig.access === "string"
      ? manifest.publishConfig.access
      : "";
  if (access && !ACCESS_VALUES.has(access)) {
    summary.problems.push(
      `publishConfig.access 只支持 public | restricted，当前值：${access}`
    );
  }
  const bin = manifest.bin;
  if (
    !bin ||
    typeof bin !== "object" ||
    typeof bin["xadmin-ext"] !== "string"
  ) {
    summary.problems.push("包清单缺少 bin.xadmin-ext 可执行入口");
  } else if (!existsSync(path.join(packageDir, bin["xadmin-ext"]))) {
    summary.problems.push(
      `bin.xadmin-ext 指向的文件不存在：${bin["xadmin-ext"]}`
    );
  }
  const exportsField = manifest.exports;
  if (!exportsField || typeof exportsField !== "object") {
    summary.problems.push("包清单缺少 exports 导出映射");
    return manifest;
  }
  for (const [key, target] of Object.entries(exportsField)) {
    if (typeof target !== "string") {
      summary.problems.push(`exports[${key}] 必须是字符串路径`);
      continue;
    }
    if (!existsSync(path.join(packageDir, target))) {
      summary.problems.push(`exports[${key}] 指向的文件不存在：${target}`);
    }
  }
  return manifest;
}

/** 执行 npm pack --dry-run 并校验发布包内容，返回 `{ ok, files, size, problems }` */
export function verifyCliPackage({ packageDir, runCommand, env }) {
  const command = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = runCommand({
    command,
    args: ["pack", "--dry-run", "--json", "--ignore-scripts"],
    cwd: packageDir,
    env
  });
  if (result.status !== 0) {
    return {
      ok: false,
      files: [],
      size: 0,
      problems: [
        `npm pack --dry-run 执行失败（退出码 ${result.status}）：${describeCommandFailure(result, "")}`
      ]
    };
  }
  const entry = parsePackJson(result.stdout);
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
  const size =
    typeof entry.size === "number"
      ? entry.size
      : (entry.files ?? []).reduce(
          (total, file) => total + (file.size ?? 0),
          0
        );
  return { ok: problems.length === 0, files, size, problems };
}

function publishWithToken({
  packageDir,
  registry,
  tag,
  access,
  token,
  otp,
  provenance,
  runCommand,
  env,
  tmpBase
}) {
  let temp;
  try {
    temp = createTempNpmrc({ registry, token, tmpDir: tmpBase });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [`无法创建临时 npm 配置：${redactSecret(message, token)}`];
  }
  try {
    const command = process.platform === "win32" ? "npm.cmd" : "npm";
    const result = runCommand({
      command,
      args: [
        "publish",
        "--ignore-scripts",
        "--registry",
        registry,
        "--tag",
        tag,
        "--access",
        access,
        ...(provenance ? ["--provenance"] : []),
        ...(otp ? ["--otp", otp] : [])
      ],
      cwd: packageDir,
      env: { ...env, NPM_CONFIG_USERCONFIG: temp.file }
    });
    if (result.status !== 0) {
      const detail = describeCommandFailure(result, token);
      return [`npm publish 失败（退出码 ${result.status}）：${detail}`];
    }
    return [];
  } finally {
    cleanupTempNpmrc(temp.dir);
  }
}

function createPublishSummary({ dryRun, registry, tag, provenancePolicy }) {
  return {
    ok: false,
    action: dryRun ? "dry-run" : "publish",
    package: null,
    version: null,
    files: [],
    totalSize: 0,
    registry,
    tag,
    dryRun,
    provenance: {
      enabled: provenancePolicy.enabled,
      required: provenancePolicy.required,
      reason: provenancePolicy.reason
    },
    problems: []
  };
}

function finalizePublish({
  summary,
  registryKind,
  env,
  packageDir,
  registry,
  tag,
  access,
  otp,
  provenance,
  runCommand,
  tmpBase
}) {
  const token = resolvePublishToken(env, { registryKind });
  if (!token) {
    summary.problems.push(
      registryKind === "private"
        ? "缺少自建 npm registry 发布凭据：请设置环境变量 XADMIN_NPM_PUBLISH_TOKEN 后重试（预演 --dry-run 不需要凭据）"
        : "缺少 npm 发布凭据：请设置环境变量 NPM_TOKEN 或 NODE_AUTH_TOKEN（自建 registry 用 XADMIN_NPM_PUBLISH_TOKEN）后重试（预演 --dry-run 不需要凭据）"
    );
    return summary;
  }
  summary.problems.push(
    ...publishWithToken({
      packageDir,
      registry,
      tag,
      access,
      token,
      otp,
      provenance,
      runCommand,
      env,
      tmpBase
    })
  );
  summary.ok = summary.problems.length === 0;
  return summary;
}

/**
 * 执行 `@xadmin-io/cli` 发布链路（默认 dry-run）。deps 可注入 runCommand / env / tmpDir
 * 以便测试，不产生真实网络调用（--publish 时由注入的 runCommand 模拟）。
 */
export function publishCli(options = {}, deps = {}) {
  const runCommand = deps.runCommand ?? defaultRunCommand;
  const verify = deps.verifyCliPackage ?? verifyCliPackage;
  const env = deps.env ?? process.env;
  const tmpBase = deps.tmpDir ?? tmpdir();
  const packageDir = path.resolve(options.packageDir ?? DEFAULT_PACKAGE_DIR);
  const dryRun = options.publish ? false : true;
  const registryCheck = validateRegistry(options.registry ?? DEFAULT_REGISTRY, {
    allowPrivateRegistry: options.allowPrivateRegistry === true
  });
  const registry = registryCheck.registry;
  const registryTarget = registryCheck.problem
    ? null
    : registryTargetOf(registry);
  const registryKind = resolveRegistryKind(registryTarget);
  const provenancePolicy = resolveProvenancePolicy({
    target: registryTarget,
    provenance: options.provenance === true,
    noProvenance: options.noProvenance === true
  });
  const tag = options.tag ?? DEFAULT_TAG;
  const access = options.access ?? DEFAULT_ACCESS;
  const summary = createPublishSummary({
    dryRun,
    registry,
    tag,
    provenancePolicy
  });
  if (!ACCESS_VALUES.has(access)) {
    summary.problems.push(
      `--access 只支持 public | restricted，当前值：${access}`
    );
  }
  if (registryCheck.problem) summary.problems.push(registryCheck.problem);
  const tagProblem = validateDistTag(tag);
  if (tagProblem) summary.problems.push(tagProblem);
  const otpProblem = validateOtp(options.otp);
  if (otpProblem) summary.problems.push(otpProblem);
  validateManifest(packageDir, summary);
  if (options.releaseTag || !dryRun) {
    const releaseTagProblem = validateReleaseTag(
      options.releaseTag,
      summary.version,
      summary.package
    );
    if (releaseTagProblem) summary.problems.push(releaseTagProblem);
  }
  if (summary.problems.length > 0) return summary;
  const verified = verify({ packageDir, runCommand, env });
  summary.files = Array.isArray(verified.files) ? verified.files : [];
  summary.totalSize = typeof verified.size === "number" ? verified.size : 0;
  if (!verified.ok) {
    const problems =
      Array.isArray(verified.problems) && verified.problems.length > 0
        ? verified.problems
        : ["发布包校验未通过"];
    summary.problems.push(...problems);
    return summary;
  }
  if (dryRun) {
    summary.ok = true;
    return summary;
  }
  if (provenancePolicy.problem) {
    summary.problems.push(provenancePolicy.problem);
  }
  const authProblem = validatePublishAuth({
    otp: options.otp,
    provenance: options.provenance === true,
    registryKind
  });
  if (authProblem) summary.problems.push(authProblem);
  if (provenancePolicy.enabled) {
    const provenanceProblem = validateProvenanceEnv(env);
    if (provenanceProblem) summary.problems.push(provenanceProblem);
  }
  if (summary.problems.length > 0) return summary;
  return finalizePublish({
    summary,
    registryKind,
    env,
    packageDir,
    registry,
    tag,
    access,
    otp: options.otp,
    provenance: provenancePolicy.enabled,
    runCommand,
    tmpBase
  });
}

/** 非 --json 模式的人类可读摘要（不含任何凭据） */
export function formatSummary(summary) {
  const provenance = summary.provenance ?? {
    enabled: false,
    required: false,
    reason: "unknown"
  };
  const lines = [
    `[cli-publish] ${summary.dryRun ? "预演（dry-run）" : "发布"}：${summary.package}@${summary.version}`,
    `[cli-publish] registry=${summary.registry} tag=${summary.tag} files=${summary.files.length} totalSize=${summary.totalSize} bytes provenance=${provenance.enabled ? "enabled" : `disabled(${provenance.reason})`}`
  ];
  for (const file of summary.files) lines.push(`  - ${file}`);
  for (const problem of summary.problems) lines.push(`[error] ${problem}`);
  return lines.join("\n");
}

function buildArgErrorSummary(argv, message) {
  const publish = argv.includes("--publish");
  return {
    ok: false,
    action: publish ? "publish" : "dry-run",
    package: null,
    version: null,
    files: [],
    totalSize: 0,
    registry: DEFAULT_REGISTRY,
    tag: DEFAULT_TAG,
    dryRun: !publish,
    provenance: {
      enabled: false,
      required: false,
      reason: "argument-error"
    },
    problems: [message]
  };
}

async function main(argv) {
  const jsonRequested = argv.includes("--json");
  let options;
  try {
    options = parsePublishArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const summary = buildArgErrorSummary(argv, message);
    if (jsonRequested) console.log(JSON.stringify(summary, null, 2));
    else console.error(formatSummary(summary));
    process.exitCode = 2;
    return;
  }
  const summary = publishCli(options);
  if (options.json) console.log(JSON.stringify(summary, null, 2));
  else if (summary.ok) console.log(formatSummary(summary));
  else console.error(formatSummary(summary));
  if (!summary.ok) process.exitCode = 1;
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
