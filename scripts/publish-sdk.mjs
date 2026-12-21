#!/usr/bin/env node
// `@xadmin-io/sdk` 发布链路脚本（默认预演，显式 --publish 才真正执行 npm publish）。
//
// 流程：
// 1. 校验包目录 `packages/xadmin-sdk` 与清单（name / version / access / tag）；
// 2. 除非 `--skip-build`，依次执行 `build:sdk`（生成 dist/）与 `build:sdk:bundle`
//    （生成 dist-bundle/）——发布包校验要求两套产物同时存在；
// 3. 调用 `verify-sdk-package.mjs`（等价 `pnpm verify:sdk:package`，内部执行
//    `npm pack --dry-run --json --ignore-scripts`）校验发布包内容；
// 4. `--dry-run`（默认）：输出将发布的文件清单 / 大小 / 版本 / 包名摘要并退出 0；
// 5. `--publish`：读取发布凭据（npmjs 用 `NPM_TOKEN` 或 `NODE_AUTH_TOKEN`；自建 registry
//    用 `XADMIN_NPM_PUBLISH_TOKEN`），缺失时输出指引并以非零退出（不联网）；凭据写入权限 0600
//    的临时 `.npmrc`（经 NPM_CONFIG_USERCONFIG 传入），执行 `npm publish --ignore-scripts`
//    后立即删除临时文件，日志 / JSON 均不输出 token。
// 6. 发布纪律：`--release-tag` 必须是本包专属 `<prefix><version>`（@xadmin-io/sdk 只接受
//    npm-sdk-vX.Y.Z，vX.Y.Z / X.Y.Z / 其他包前缀一律拒绝且不调用 npm）；dist-tag 只允许白名单；
//    npm 公共仓必须启用 `--provenance`（GitHub Actions OIDC，需 workflow `id-token: write`
//    与 package.json 的 repository 字段）；自建 registry 可用 `--no-provenance` 显式关闭
//    OIDC provenance 并在 JSON 摘要 / 发布记录中标注，鉴权由 token 完成；
// 7. registry 主机白名单：默认只允许 npm 公共仓（`https://registry.npmjs.org/`，仅 https）或
//    本机回环地址（仅供 dry-run / 本地桩 registry 测试）；自建 registry 需显式传
//    `--allow-private-registry` 且仅允许 https（workflow 仅在仓库 secret
//    `XADMIN_NPM_REGISTRY_URL` 非空时传入），未开启时任意外部主机在参数解析阶段即报错，
//    避免发布令牌被导向非预期主机。
//
// 用法：
//   node scripts/publish-sdk.mjs --dry-run [--json] [--skip-build]
//   node scripts/publish-sdk.mjs --publish [--registry <url>] [--allow-private-registry]
//                                 [--tag <dist-tag>] [--access public|restricted]
//                                 [--skip-build] [--json] [--provenance | --no-provenance]
//                                 --release-tag <npm-sdk-vX.Y.Z>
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
import { verifySdkPackage } from "./verify-sdk-package.mjs";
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
  "packages/xadmin-sdk"
);
export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
export const DEFAULT_TAG = "latest";
export const DEFAULT_ACCESS = "public";
const ACCESS_VALUES = new Set(["public", "restricted"]);
const BUILD_STEPS = [{ name: "build:sdk" }, { name: "build:sdk:bundle" }];
/** 发布包校验要求的构建产物（dist 与 dist-bundle 需同时存在） */
export const REQUIRED_BUILD_FILES = Object.freeze([
  "dist/index.js",
  "dist/index.d.ts",
  "dist-bundle/index.js",
  "dist-bundle/index.d.ts",
  "dist-bundle/style.css"
]);

/** 解析命令行参数；未知参数 / 缺失参数值 / 冲突组合直接抛错 */
export function parsePublishArgs(argv = []) {
  const options = {
    dryRun: true,
    publish: false,
    registry: DEFAULT_REGISTRY,
    tag: DEFAULT_TAG,
    access: DEFAULT_ACCESS,
    skipBuild: false,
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
      case "--skip-build":
        options.skipBuild = true;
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
  const dir = mkdtempSync(path.join(tmpDir, "xadmin-sdk-publish-"));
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

/** 校验包目录与清单字段；成功时写入 summary.package / summary.version */
function validatePackage(packageDir, summary) {
  const manifestPath = path.join(packageDir, "package.json");
  if (!existsSync(manifestPath)) {
    summary.problems.push(`包目录无效：缺少 ${manifestPath}`);
    return;
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    summary.problems.push(`无法解析包清单 ${manifestPath}：${message}`);
    return;
  }
  summary.package = typeof manifest.name === "string" ? manifest.name : null;
  summary.version =
    typeof manifest.version === "string" ? manifest.version : null;
  if (!summary.package) summary.problems.push("包清单缺少 name");
  if (!summary.version) summary.problems.push("包清单缺少 version");
}

function findMissingBuildFiles(packageDir) {
  return REQUIRED_BUILD_FILES.filter(
    rel => !existsSync(path.join(packageDir, rel))
  );
}

function runBuildSteps({ runCommand, env }) {
  const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  for (const step of BUILD_STEPS) {
    const result = runCommand({
      command,
      args: ["run", step.name],
      cwd: CLIENT_ROOT,
      env
    });
    if (result.status !== 0) {
      const detail = describeCommandFailure(result, "");
      return [
        `构建步骤 pnpm ${step.name} 失败（退出码 ${result.status}）：${detail}`
      ];
    }
  }
  return [];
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

/** 发布前安全校验：包专属 release tag、provenance 策略、鉴权、OIDC 环境（dry-run 只校验显式传入的 tag） */
function collectPublishGuardProblems(
  options,
  { packageName, version, env, dryRun, registryTarget }
) {
  const problems = [];
  if (options.releaseTag || !dryRun) {
    const releaseTagProblem = validateReleaseTag(
      options.releaseTag,
      version,
      packageName
    );
    if (releaseTagProblem) problems.push(releaseTagProblem);
  }
  if (dryRun) return problems;
  const registryKind = resolveRegistryKind(registryTarget);
  const provenancePolicy = resolveProvenancePolicy({
    target: registryTarget,
    provenance: options.provenance === true,
    noProvenance: options.noProvenance === true
  });
  if (provenancePolicy.problem) problems.push(provenancePolicy.problem);
  const authProblem = validatePublishAuth({
    otp: options.otp,
    provenance: options.provenance === true,
    registryKind
  });
  if (authProblem) problems.push(authProblem);
  if (provenancePolicy.enabled) {
    const provenanceProblem = validateProvenanceEnv(env);
    if (provenanceProblem) problems.push(provenanceProblem);
  }
  return problems;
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
 * 执行 SDK 发布链路（默认 dry-run）。deps 可注入 runCommand / verifySdkPackage /
 * env / tmpDir 以便测试，不产生真实网络调用（--publish 时由注入的 runCommand 模拟）。
 */
export function publishSdk(options = {}, deps = {}) {
  const runCommand = deps.runCommand ?? defaultRunCommand;
  const verify = deps.verifySdkPackage ?? verifySdkPackage;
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
  validatePackage(packageDir, summary);
  summary.problems.push(
    ...collectPublishGuardProblems(options, {
      packageName: summary.package,
      version: summary.version,
      env,
      dryRun,
      registryTarget
    })
  );
  if (summary.problems.length > 0) return summary;
  if (!options.skipBuild) {
    summary.problems.push(...runBuildSteps({ runCommand, env }));
    if (summary.problems.length > 0) return summary;
  } else {
    const missing = findMissingBuildFiles(packageDir);
    if (missing.length > 0) {
      summary.problems.push(
        `已指定 --skip-build 但缺少构建产物：${missing.join(", ")}（请先运行 pnpm build:sdk && pnpm build:sdk:bundle）`
      );
      return summary;
    }
  }
  const verified = verify({ packageDir });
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
    `[sdk-publish] ${summary.dryRun ? "预演（dry-run）" : "发布"}：${summary.package}@${summary.version}`,
    `[sdk-publish] registry=${summary.registry} tag=${summary.tag} files=${summary.files.length} totalSize=${summary.totalSize} bytes provenance=${provenance.enabled ? "enabled" : `disabled(${provenance.reason})`}`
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
  const summary = publishSdk(options);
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
