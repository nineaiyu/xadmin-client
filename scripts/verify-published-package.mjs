#!/usr/bin/env node
// 发布后核验（publish-sdk.yml / publish-cli.yml 真实发布分支调用；dry-run 不调用）。
//
// 在全新临时目录 + 独立 npm cache 下执行：
//   npm view <pkg>@<version> version dist.integrity --registry <url> --json
// 校验目标 registry 已可见该版本且返回 dist.integrity（SRI）；失败退出码非 0，job 随之失败。
//
// 凭据只从环境变量读取：自建 registry 用 XADMIN_NPM_PUBLISH_TOKEN（或显式 NODE_AUTH_TOKEN），
// npm 公共仓公开读取无需凭据；token 写入 0600 临时 .npmrc（NPM_CONFIG_USERCONFIG），
// 输出 / 错误信息均脱敏，不输出 token。
//
// 用法：
//   node scripts/verify-published-package.mjs \
//     --manifest packages/xadmin-sdk/package.json \
//     --registry "https://registry.npmjs.org/" [--allow-private-registry] [--json]
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  resolveRegistryKind,
  resolveRegistryToken,
  validateRegistryUrl
} from "./lib/publish-policy.mjs";

export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";

function redactSecret(text, secret) {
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

function buildAuthLine(registry, token) {
  const url = new URL(registry);
  const pathname = url.pathname.endsWith("/")
    ? url.pathname
    : `${url.pathname}/`;
  return `//${url.host}${pathname}:_authToken=${token}`;
}

/** 解析命令行参数；未知参数 / 缺值 / 非法 registry 直接抛错 */
export function parseVerifyArgs(argv = []) {
  const options = {
    manifest: "",
    registry: DEFAULT_REGISTRY,
    allowPrivateRegistry: false,
    json: false
  };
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
      case "--manifest":
        options.manifest = takeValue().trim();
        break;
      case "--registry":
        options.registry = takeValue().trim();
        break;
      case "--allow-private-registry":
        options.allowPrivateRegistry = true;
        break;
      case "--json":
        options.json = true;
        break;
      default:
        throw new Error(`未知参数：${raw}`);
    }
  }
  if (!options.manifest) throw new Error("--manifest <package.json> 必填");
  if (!options.registry) throw new Error("--registry 不能为空");
  const registryCheck = validateRegistryUrl(options.registry, {
    allowPrivateRegistry: options.allowPrivateRegistry
  });
  if (registryCheck.problem) throw new Error(registryCheck.problem);
  options.registry = registryCheck.registry;
  options.manifest = path.resolve(options.manifest);
  return options;
}

function readManifest(manifestPath, summary) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    summary.problems.push(`无法读取包清单 ${manifestPath}：${message}`);
    return null;
  }
  const name = typeof manifest?.name === "string" ? manifest.name.trim() : "";
  const version =
    typeof manifest?.version === "string" ? manifest.version.trim() : "";
  summary.package = name || null;
  summary.version = version || null;
  if (!name) summary.problems.push("包清单缺少 name");
  if (!version) summary.problems.push("包清单缺少 version");
  return name && version ? { name, version } : null;
}

function parseNpmViewOutput(stdout) {
  const text = String(stdout ?? "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function executeNpmView({
  runCommand,
  manifest,
  registry,
  token,
  env,
  tmpBase
}) {
  const workDir = mkdtempSync(path.join(tmpBase, "xadmin-verify-publish-"));
  try {
    const npmrcPath = path.join(workDir, ".npmrc");
    const npmrcLines = [`registry=${registry}`];
    if (token) npmrcLines.push(buildAuthLine(registry, token));
    writeFileSync(npmrcPath, `${npmrcLines.join("\n")}\n`, {
      encoding: "utf-8",
      mode: 0o600
    });
    const cacheDir = path.join(workDir, "npm-cache");
    const command = process.platform === "win32" ? "npm.cmd" : "npm";
    const result = runCommand({
      command,
      args: [
        "view",
        `${manifest.name}@${manifest.version}`,
        "version",
        "dist.integrity",
        "--json",
        "--registry",
        registry
      ],
      cwd: workDir,
      env: {
        ...env,
        NPM_CONFIG_USERCONFIG: npmrcPath,
        npm_config_userconfig: npmrcPath,
        NPM_CONFIG_CACHE: cacheDir,
        npm_config_cache: cacheDir,
        NPM_CONFIG_UPDATE_NOTIFIER: "false",
        NPM_CONFIG_FUND: "false",
        NPM_CONFIG_AUDIT: "false"
      }
    });
    if (result.status !== 0) {
      const detail = redactSecret(
        result.stderr || result.stdout || result.error || "",
        token
      );
      return {
        stdout: "",
        problem: `发布后核验 npm view 失败（退出码 ${result.status}）：${truncateTail(detail)}`
      };
    }
    return { stdout: result.stdout, problem: null };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

function evaluateNpmViewOutput(parsed, manifest, summary) {
  const observedVersion =
    typeof parsed === "string"
      ? parsed
      : typeof parsed?.version === "string"
        ? parsed.version
        : "";
  const integrity =
    typeof parsed?.dist?.integrity === "string"
      ? parsed.dist.integrity
      : typeof parsed?.["dist.integrity"] === "string"
        ? parsed["dist.integrity"]
        : "";
  summary.version = manifest.version;
  summary.integrity = integrity || null;
  if (observedVersion !== manifest.version) {
    summary.problems.push(
      `发布后核验版本不一致：registry 返回 ${observedVersion || "<空>"}，期望 ${manifest.version}`
    );
  }
  if (!integrity) {
    summary.problems.push(
      `发布后核验缺少 dist.integrity：${manifest.name}@${manifest.version} 完整性信息不可用`
    );
  }
  summary.ok = summary.problems.length === 0;
}

/**
 * 执行发布后核验（可注入 runCommand / env / tmpDir 以便单测）。
 * 返回 `{ ok, package, version, registry, integrity, problems }`。
 */
export function verifyPublishedPackage(options = {}, deps = {}) {
  const runCommand = deps.runCommand ?? defaultRunCommand;
  const env = deps.env ?? process.env;
  const tmpBase = deps.tmpDir ?? tmpdir();
  const registryCheck = validateRegistryUrl(
    options.registry ?? DEFAULT_REGISTRY,
    { allowPrivateRegistry: options.allowPrivateRegistry === true }
  );
  const registry = registryCheck.registry;
  const summary = {
    ok: false,
    package: null,
    version: null,
    registry,
    integrity: null,
    problems: []
  };
  if (registryCheck.problem) {
    summary.problems.push(registryCheck.problem);
    return summary;
  }
  let target;
  try {
    target = new URL(registry);
  } catch {
    summary.problems.push(`无效的 registry 地址：${registry}`);
    return summary;
  }
  const manifestPath = path.resolve(
    options.manifest ?? path.join(process.cwd(), "package.json")
  );
  const manifest = readManifest(manifestPath, summary);
  if (!manifest) return summary;
  const registryKind = resolveRegistryKind(target);
  const token = resolveRegistryToken(env, { registryKind });
  if (registryKind === "private" && !token) {
    summary.problems.push(
      "缺少自建 npm registry 读取凭据：请设置环境变量 XADMIN_NPM_PUBLISH_TOKEN 后重试"
    );
    return summary;
  }
  const viewResult = executeNpmView({
    runCommand,
    manifest,
    registry,
    token,
    env,
    tmpBase
  });
  if (viewResult.problem) {
    summary.problems.push(viewResult.problem);
    return summary;
  }
  const parsed = parseNpmViewOutput(viewResult.stdout);
  if (!parsed) {
    summary.problems.push("无法解析 npm view --json 输出");
    return summary;
  }
  evaluateNpmViewOutput(parsed, manifest, summary);
  return summary;
}

/** 非 --json 模式的人类可读摘要（不含任何凭据） */
export function formatVerifySummary(summary) {
  const lines = [
    `[verify-publish] ${summary.package}@${summary.version} registry=${summary.registry} integrity=${summary.integrity ?? "<空>"}`
  ];
  for (const problem of summary.problems) lines.push(`[error] ${problem}`);
  return lines.join("\n");
}

function buildArgErrorSummary(message) {
  return {
    ok: false,
    package: null,
    version: null,
    registry: DEFAULT_REGISTRY,
    integrity: null,
    problems: [message]
  };
}

async function main(argv) {
  const jsonRequested = argv.includes("--json");
  let options;
  try {
    options = parseVerifyArgs(argv);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const summary = buildArgErrorSummary(message);
    if (jsonRequested) console.log(JSON.stringify(summary, null, 2));
    else console.error(formatVerifySummary(summary));
    process.exitCode = 2;
    return;
  }
  const summary = verifyPublishedPackage(options);
  if (options.json) console.log(JSON.stringify(summary, null, 2));
  else if (summary.ok) console.log(formatVerifySummary(summary));
  else console.error(formatVerifySummary(summary));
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
